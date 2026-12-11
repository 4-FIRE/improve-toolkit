/**
 * DSH adapter for Improve Toolkit.
 *
 * The shared Python code owns memory storage, startup guidance and the MCP
 * tool contracts. This adapter only connects those shared pieces to DSH:
 * - `memory` and `memory_recall` become native tools with the session working
 *   directory filled in automatically, so project and global memory work the
 *   same way they do in the other hosts.
 * - `skills/` are registered as runtime skills, including their invocation
 *   policy from `SKILL.md` frontmatter.
 * - `session_context.py` and `load_memory.py` run for every new, resumed,
 *   cleared or compacted agent and inject the same bounded context the other
 *   hosts receive from SessionStart hooks.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const exec = promisify(execFile);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const skillsDir = join(root, 'skills');
const scriptsDir = join(root, 'scripts');

const UNAVAILABLE =
  'Improve Toolkit memory tools are unavailable. Do not assume there are no saved memories. ' +
  'Tell the user the startup error; they can fix it and start a new session.';

const TRUTHY = new Set(['1', 'true', 'yes', 'on']);

/** @type {{ version: string }} */
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

export const name = 'improve-toolkit';
export const inject = ['agents', 'tools', 'workingDirectory'];

/**
 * Parse the small YAML frontmatter subset used by bundled skills.
 * @param {string} source
 * @returns {{ name: string, description: string, content: string, whenToUse?: string, disableModelInvocation: boolean } | undefined}
 */
export function parseSkillSource(source) {
  const text = source.replace(/^\uFEFF/, '');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return undefined;
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const field = line.match(/^([A-Za-z0-9_-]+):[ \t]*(.*)$/);
    if (!field) continue;
    let value = field[2].trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      try {
        value = JSON.parse(value);
      } catch {
        value = value.slice(1, -1);
      }
    } else if (value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1).replaceAll("''", "'");
    }
    fields[field[1]] = value;
  }
  if (!fields.name || !fields.description) return undefined;
  const disable = String(fields['disable-model-invocation'] ?? '').trim().toLowerCase();
  return {
    name: fields.name,
    description: fields.description,
    content: text.slice(match[0].length),
    ...(fields.whenToUse ? { whenToUse: fields.whenToUse } : {}),
    disableModelInvocation: TRUTHY.has(disable),
  };
}

/**
 * Keep only the JSON-Schema vocabulary DSH tools accept. MCP schemas may carry
 * `minimum`, `maximum` and other annotations that DSH rejects before a call.
 * @param {unknown} node
 * @returns {unknown}
 */
export function dshSchema(node) {
  if (Array.isArray(node)) return node.map(dshSchema);
  if (!node || typeof node !== 'object') return node;
  const source = /** @type {Record<string, unknown>} */ (node);
  /** @type {Record<string, unknown>} */
  const result = {};
  if (typeof source.type === 'string') result.type = source.type;
  if (Array.isArray(source.oneOf)) result.oneOf = source.oneOf.map(dshSchema);
  if (source.properties && typeof source.properties === 'object') {
    result.properties = Object.fromEntries(
      Object.entries(source.properties).map(([key, value]) => [key, dshSchema(value)]),
    );
  }
  if (Array.isArray(source.required)) result.required = source.required.filter((key) => typeof key === 'string');
  if (typeof source.additionalProperties === 'boolean') result.additionalProperties = source.additionalProperties;
  if (source.items !== undefined) result.items = dshSchema(source.items);
  if (Array.isArray(source.enum)) result.enum = [...source.enum];
  if ('const' in source) result.const = source.const;
  if (typeof source.description === 'string') result.description = source.description;
  if (typeof source.title === 'string') result.title = source.title;
  if ('default' in source) result.default = source.default;
  if ('examples' in source) result.examples = source.examples;
  return result;
}

/**
 * Parse a JSON value received over the Typert remote bridge.
 * @param {unknown} input
 * @returns {unknown}
 */
function parseJsonValue(input) {
  if (input === null || typeof input === 'string' || typeof input === 'boolean') return input;
  if (typeof input === 'number' && Number.isFinite(input)) return input;
  if (Array.isArray(input)) return input.map(parseJsonValue);
  if (input && typeof input === 'object' && Object.getPrototypeOf(input) === Object.prototype) {
    return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, parseJsonValue(value)]));
  }
  throw new Error('Expected a JSON value');
}

const jsonCodec = {
  mode: 'strict',
  typeSymbol: 'improve-toolkit#Json',
  create: () => ({ parse: parseJsonValue }),
};

const memoryRemote = {
  package: 'improve-toolkit',
  descriptors: ['state', 'mutate'].map((method) => ({
    id: `improve-toolkit#Memory.${method}`,
    service: 'improveMemory',
    namespace: 'improveMemory',
    method,
    invocation: { kind: 'direct' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: jsonCodec }],
    cancellation: { parameter: 'signal' },
    result: jsonCodec,
  })),
};

const memoryServiceModel = {
  services: [{
    key: 'improveMemory',
    exportName: 'Memory',
    description: 'Project and global Improve Toolkit memory management for the Web page.',
    tags: [],
    members: memoryRemote.descriptors.map(({ method }) => ({
      kind: 'method',
      name: method,
      signature: `async ${method}(request: Json, signal?: AbortSignal): Promise<Json>`,
    })),
    types: [{
      name: 'Json',
      declaration: 'type Json = null | boolean | number | string | Json[] | { [key: string]: Json };',
    }],
  }],
  events: [],
  objects: [],
};

function failure(error) {
  return {
    ok: false,
    error: {
      code: error?.code ?? 'MEMORY_REMOTE_ERROR',
      message: error instanceof Error ? error.message : String(error),
    },
  };
}

/**
 * Browser-facing memory operations. The page sends the selected project
 * directory; the Host forwards the request to the shared MCP server so the
 * page and the agent use the same validation, locking and revision rules.
 * @param {{ callTool: (name: string, args: object, signal?: AbortSignal) => Promise<string> }} runtime
 * @param {string} defaultProjectDir
 */
export function createMemoryService(runtime, defaultProjectDir) {
  const projectDirectory = (request) => {
    const requested = request && typeof request.projectDir === 'string' ? request.projectDir.trim() : '';
    return requested || defaultProjectDir;
  };
  const scopeOf = (request) => (request?.scope === 'global' ? 'global' : 'project');

  return {
    async state(request = {}, signal) {
      try {
        const projectDir = projectDirectory(request);
        if (!projectDir) throw Object.assign(new Error('Select a project directory first.'), { code: 'PROJECT_REQUIRED' });
        const scope = scopeOf(request);
        const args = { project_dir: projectDir, scope };
        if (request.mode === 'get') {
          if (typeof request.entryId !== 'string' || !request.entryId) {
            throw Object.assign(new Error('entryId is required for mode=get.'), { code: 'INVALID_REQUEST' });
          }
          args.mode = 'get';
          args.entry_id = request.entryId;
        } else {
          args.mode = typeof request.query === 'string' && request.query.trim() ? 'relevant' : 'browse';
          if (args.mode === 'relevant') args.query = request.query.trim();
          else if (typeof request.query === 'string' && request.query.trim()) args.query = request.query.trim();
          args.limit = Math.min(20, Math.max(1, Number.isInteger(request.limit) ? request.limit : 20));
          args.offset = Number.isInteger(request.offset) && request.offset >= 0 ? request.offset : 0;
          if (typeof request.expectedRevision === 'string' && request.expectedRevision) {
            args.expected_revision = request.expectedRevision;
          }
          if (['all', 'memory', 'user'].includes(request.target)) args.target = request.target;
        }
        return { ok: true, data: JSON.parse(await runtime.callTool('memory_recall', args, signal)) };
      } catch (error) {
        return failure(error);
      }
    },

    async mutate(request = {}, signal) {
      try {
        const projectDir = projectDirectory(request);
        if (!projectDir) throw Object.assign(new Error('Select a project directory first.'), { code: 'PROJECT_REQUIRED' });
        const args = {
          project_dir: projectDir,
          scope: scopeOf(request),
          action: request.action,
          target: request.target === 'user' ? 'user' : 'memory',
          confirmation:
            typeof request.confirmation === 'string' && request.confirmation.trim()
              ? request.confirmation.trim()
              : 'Confirmed in DSH memory UI',
        };
        if (typeof request.content === 'string') args.content = request.content;
        if (typeof request.entryId === 'string') args.entry_id = request.entryId;
        if (typeof request.expectedRevision === 'string') args.expected_revision = request.expectedRevision;
        if (typeof request.startup === 'boolean') args.startup = request.startup;
        return { ok: true, data: JSON.parse(await runtime.callTool('memory', args, signal)) };
      } catch (error) {
        return failure(error);
      }
    },
  };
}

/**
 * Build the user-role context message. Unknown message-source kinds fall
 * through to opaque context in DSH, so no module augmentation is needed.
 * @param {string} text
 */
export function contextMessage(text) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'improve-toolkit', form: 'instructions' },
  };
}

function baseEnvironment() {
  /** @type {Record<string, string>} */
  const environment = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) environment[key] = value;
  }
  environment.IMPROVE_HOST = 'dsh';
  environment.PYTHONIOENCODING = 'utf-8';
  // The MCP server receives an explicit project_dir per call; an inherited
  // value would otherwise make every session write into the same project.
  delete environment.IMPROVE_PROJECT_DIR;
  return environment;
}

function projectEnvironment(projectDir) {
  return { ...baseEnvironment(), IMPROVE_PROJECT_DIR: projectDir };
}

/** @param {ReturnType<typeof baseEnvironment>} environment */
async function findPython(environment) {
  const candidates = environment.IMPROVE_PYTHON
    ? [[environment.IMPROVE_PYTHON]]
    : [['py', '-3'], ['python3'], ['python']];
  for (const [command, ...args] of candidates) {
    try {
      await exec(command, [...args, '-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)'], {
        env: environment,
        timeout: 10000,
      });
      return { command, args };
    } catch {
      // Try the next interpreter; an explicit override has no fallback.
    }
  }
  throw new Error('Python 3.10+ not found. Check IMPROVE_PYTHON or install Python.');
}

/**
 * @param {(ctx: any) => void} registerTools
 * @param {(environment: ReturnType<typeof baseEnvironment>) => Promise<{ command: string, args: string[] }>} ensurePython
 */
function createRuntime(registerTools, ensurePython) {
  let client;
  let transport;
  let connecting;
  let closed = false;
  /** @type {Set<string>} */
  const registered = new Set();

  async function connectClient() {
    const environment = baseEnvironment();
    const python = await ensurePython(environment);
    const nextTransport = new StdioClientTransport({
      command: python.command,
      args: [...python.args, join(root, 'servers', 'server.py')],
      cwd: root,
      env: environment,
      stderr: 'pipe',
    });
    let stderr = '';
    nextTransport.stderr?.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    const nextClient = new Client({ name: 'improve-toolkit-dsh', version });
    try {
      await nextClient.connect(nextTransport, { timeout: 120000 });
    } catch (error) {
      await nextTransport.close().catch(() => {});
      throw new Error(`${error instanceof Error ? error.message : error}${stderr ? `\n${stderr}` : ''}`);
    }
    try {
      const { tools } = await nextClient.listTools();
      client = nextClient;
      transport = nextTransport;
      for (const tool of tools) {
        if (registered.has(tool.name)) continue;
        registered.add(tool.name);
        registerTools(tool);
      }
    } catch (error) {
      await nextClient.close().catch(() => {});
      await nextTransport.close().catch(() => {});
      throw error;
    }
    return nextClient;
  }

  async function ensureClient() {
    if (closed) throw new Error(UNAVAILABLE);
    if (client) return client;
    if (connecting) return connecting;
    connecting = connectClient();
    try {
      return await connecting;
    } finally {
      connecting = undefined;
    }
  }

  async function callTool(name, args, signal) {
    const active = await ensureClient();
    const result = await active.callTool(
      { name, arguments: args },
      undefined,
      { signal, timeout: 120000 },
    );
    const content = Array.isArray(result.content) ? result.content : [];
    const text = content
      .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('\n');
    if (result.isError) throw new Error(text || `${name} failed.`);
    return text;
  }

  async function close() {
    if (closed) return;
    closed = true;
    const activeClient = client;
    const activeTransport = transport;
    client = undefined;
    transport = undefined;
    try {
      await activeClient?.close();
    } catch {
      // A transport that already failed needs no second cleanup.
    }
    try {
      await activeTransport?.close();
    } catch {
      // Ignore an already-closed transport.
    }
  }

  return { ensureClient, callTool, close };
}

function readSkills() {
  /** @type {Array<ReturnType<typeof parseSkillSource> & { path: string }>} */
  const skills = [];
  let entries;
  try {
    entries = readdirSync(skillsDir, { withFileTypes: true });
  } catch {
    return skills;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = join(skillsDir, entry.name, 'SKILL.md');
    let parsed;
    try {
      parsed = parseSkillSource(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    if (parsed) skills.push({ ...parsed, path: file });
  }
  return skills;
}

function sessionDirectory(ctx, agent) {
  try {
    const directory = ctx.workingDirectory.get(agent.session);
    if (typeof directory === 'string' && directory) return directory;
  } catch {
    // Fall back to the session header when the directory service is absent.
  }
  const cwd = agent?.session?.cwd;
  return typeof cwd === 'string' && cwd ? cwd : process.cwd();
}

/**
 * @param {any} ctx
 */
export function apply(ctx) {
  /** @type {Array<() => void>} */
  const disposers = [];
  /** @type {{ command: string, args: string[] } | undefined} */
  let python;
  const ensurePython = async (environment) => {
    python ??= await findPython(environment);
    return python;
  };
  const runtime = createRuntime((tool) => {
    if (tool.name !== 'memory' && tool.name !== 'memory_recall') return;
    try {
      disposers.push(ctx.tools.register({
        name: tool.name,
        description: typeof tool.description === 'string' && tool.description ? tool.description : tool.name,
        parameters: dshSchema(tool.inputSchema ?? { type: 'object', properties: {} }),
        output: {
          schema: { type: 'string' },
          render: (_args, value) => [{ type: 'text', text: String(value) }],
        },
        timeoutMs: 120000,
        async execute(args, execution) {
          const parsed = args && typeof args === 'object' ? args : {};
          const projectDir = parsed.project_dir ?? sessionDirectory(ctx, execution.agent);
          return runtime.callTool(
            tool.name,
            { ...parsed, project_dir: projectDir },
            execution.signal,
          );
        },
      }));
    } catch (error) {
      ctx.logger?.warn('improve-toolkit: cannot register %s: %o', tool.name, error);
    }
  }, ensurePython);

  const skills = typeof ctx.get === 'function' ? ctx.get('skills') : ctx.skills;
  if (skills) {
    for (const skill of readSkills()) {
      try {
        disposers.push(skills.register({
          name: skill.name,
          description: skill.description,
          // DSH validates the origin bucket on every skill definition it loads.
          // Runtime registrations use the `runtime` bucket reserved for this path.
          source: 'runtime',
          content: skill.content,
          path: skill.path,
          ...(skill.whenToUse ? { whenToUse: skill.whenToUse } : {}),
          invocation: {
            modelInvocable: !skill.disableModelInvocation,
            userInvocable: true,
          },
          resourceBase: { kind: 'directory', path: dirname(skill.path) },
        }));
      } catch (error) {
        ctx.logger?.warn('improve-toolkit: cannot register skill %s: %o', skill.name, error);
      }
    }
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['typert'], (scope) => {
      const service = createMemoryService(runtime, ctx.workingDirectory.defaultDirectory ?? process.cwd());
      Object.defineProperty(service, 'typertRemote', {
        value: Object.freeze({ service, serviceKey: 'improveMemory', namespace: 'improveMemory' }),
      });
      const unprovide = scope.provide('improveMemory', service);
      const unregister = scope.typert.register({
        package: memoryRemote.package,
        face: 'host',
        schemas: [],
        model: memoryServiceModel,
        invocations: memoryRemote.descriptors,
      });
      scope.effect(() => async () => {
        await unregister();
        unprovide?.();
      });
    });
  }

  ctx.effect(() => () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch {
        // A registration may already be gone during plugin unload.
      }
    }
    void runtime.close();
  });

  async function startupContext(projectDir, signal) {
    const environment = projectEnvironment(projectDir);
    python ??= await findPython(environment);
    /** @type {string[]} */
    const sections = [];
    for (const script of ['session_context.py', 'load_memory.py']) {
      const { stdout } = await exec(
        python.command,
        [...python.args, join(scriptsDir, script)],
        { cwd: projectDir, env: environment, timeout: 30000, maxBuffer: 1024 * 1024, signal },
      );
      const text = JSON.parse(stdout)?.hookSpecificOutput?.additionalContext;
      if (typeof text !== 'string') throw new Error(`Invalid startup output from ${script}`);
      if (text) sections.push(text);
    }
    return sections.join('\n\n');
  }

  ctx.on('agent/created', async ({ agent, signal }) => {
    if (signal?.aborted) return;
    const projectDir = sessionDirectory(ctx, agent);
    /** @type {string} */
    let context = '';
    let connected = false;
    try {
      [context, connected] = await Promise.all([
        startupContext(projectDir, signal).catch((error) => {
          ctx.logger?.warn('improve-toolkit: cannot load startup context: %o', error);
          return '';
        }),
        runtime.ensureClient().then(() => true).catch((error) => {
          ctx.logger?.warn('improve-toolkit: cannot start memory tools: %o', error);
          return false;
        }),
      ]);
    } catch (error) {
      ctx.logger?.warn('improve-toolkit: startup failed: %o', error);
    }
    const parts = [];
    if (context) parts.push(context);
    if (!connected) parts.push(UNAVAILABLE);
    if (parts.length === 0 || signal?.aborted) return;
    try {
      agent.inject(contextMessage(parts.join('\n\n')));
    } catch (error) {
      ctx.logger?.warn('improve-toolkit: cannot inject startup context: %o', error);
    }
  });

  // Connect in the background so the first model step already has the memory
  // tools. A failure is retried from `agent/created` and from the next call.
  void runtime.ensureClient().catch((error) => {
    ctx.logger?.warn('improve-toolkit: initial memory connection failed: %o', error);
  });
}
