import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { apply, contextMessage, createMemoryService, dshSchema, parseSkillSource } from "../index.js";

for (const name of ["IMPROVE_DATA_DIR", "IMPROVE_MEMORY_DIR", "IMPROVE_PROJECT_DIR"]) delete process.env[name];

function host(cwd) {
  const handlers = new Map();
  const tools = new Map();
  const skills = new Map();
  const warnings = [];
  const cleanups = [];
  const ctx = {
    tools: {
      register(definition) {
        tools.set(definition.name, definition);
        return () => tools.delete(definition.name);
      },
    },
    skills: {
      register(skill) {
        skills.set(skill.name, skill);
        return () => skills.delete(skill.name);
      },
    },
    workingDirectory: { get: (session) => session?.cwd ?? cwd },
    logger: { warn: (...args) => warnings.push(args) },
    effect(callback) {
      cleanups.push(callback());
    },
    on(name, handler) {
      handlers.set(name, handler);
      return () => handlers.delete(name);
    },
  };
  apply(ctx);
  return {
    handlers, tools, skills, warnings, cwd,
    dispose: () => cleanups.forEach((cleanup) => cleanup?.()),
  };
}

function agent(cwd) {
  const messages = [];
  return {
    messages,
    session: { cwd },
    inject(message) {
      messages.push(message);
    },
  };
}

async function call(tools, name, args, execution) {
  const definition = tools.get(name);
  assert.ok(definition, `${name} must be registered`);
  return JSON.parse(await definition.execute(args, execution));
}

test("DSH exposes project and global memory, shared skills and startup context", async () => {
  const project = await mkdtemp(join(tmpdir(), "improve dsh 项目 "));
  const other = await mkdtemp(join(tmpdir(), "improve dsh other "));
  const previous = Object.fromEntries(
    ["HOME", "USERPROFILE", "IMPROVE_GLOBAL_MEMORY_DIR"].map((name) => [name, process.env[name]]),
  );
  process.env.HOME = join(project, "home");
  process.env.USERPROFILE = join(project, "home");
  process.env.IMPROVE_GLOBAL_MEMORY_DIR = join(project, "global-memory");
  const dsh = host(project);
  try {
    const current = agent(project);
    await dsh.handlers.get("agent/created")({ agent: current, source: "startup" });
    assert.deepEqual(dsh.warnings, []);
    assert.equal(current.messages.length, 1);
    const startup = current.messages[0];
    assert.equal(startup.role, "user");
    assert.equal(startup.source.kind, "improve-toolkit");
    assert.match(startup.content[0].text, /Improve Toolkit/);

    assert.deepEqual([...dsh.tools.keys()].sort(), ["memory", "memory_recall"]);
    assert.equal(dsh.tools.get("memory_recall").parameters.properties.limit.minimum, undefined);
    assert.deepEqual([...dsh.skills.keys()].sort(), [
      "answer-me", "clarify-request", "grill-with-docs", "improve", "restate-goal", "review-prompt", "roundtable", "unseen-question",
    ]);
    assert.equal(dsh.skills.get("improve").invocation.modelInvocable, true);
    for (const skill of dsh.skills.values()) assert.equal(typeof skill.source, "string");
    assert.equal(dsh.skills.get("improve").source, "runtime");
    assert.equal(dsh.skills.get("answer-me").invocation.modelInvocable, false);
    assert.equal(dsh.skills.get("answer-me").invocation.userInvocable, true);
    assert.ok(!dsh.skills.get("improve").content.includes("description:"));

    const execution = { agent: current, signal: new AbortController().signal };
    const added = await call(dsh.tools, "memory", {
      action: "add", target: "memory", content: "Project uses cedar fixtures.", startup: true,
      confirmation: "User confirmed project fixture fact.",
    }, execution);
    assert.equal(added.success, true);
    assert.match(await readFile(join(project, ".improve-toolkit/memories/MEMORY.md"), "utf8"), /cedar/);
    assert.match(await readFile(join(project, ".improve-toolkit/.gitignore"), "utf8"), /^\*$/m);

    const recalled = await call(dsh.tools, "memory_recall", { query: "cedar" }, execution);
    assert.equal(recalled.results.project.entries[0].content, "Project uses cedar fixtures.");

    // A second session in another project must not see the first project's memory.
    const elsewhere = agent(other);
    const otherExecution = { agent: elsewhere, signal: new AbortController().signal };
    const isolated = await call(dsh.tools, "memory_recall", { query: "cedar" }, otherExecution);
    assert.equal(isolated.results.project.entries.length, 0);
    const explicit = await call(dsh.tools, "memory_recall", {
      query: "cedar", project_dir: project,
    }, otherExecution);
    assert.equal(explicit.results.project.entries.length, 1);

    // Both scopes remain available from DSH, and the global scope crosses projects.
    const global = await call(dsh.tools, "memory", {
      action: "add", target: "user", scope: "global", content: "User prefers maple examples.",
      confirmation: "User confirmed global preference.",
    }, execution);
    assert.equal(global.success, true);
    assert.equal(global.scope, "global");
    const shared = await call(dsh.tools, "memory_recall", { query: "maple" }, otherExecution);
    assert.equal(shared.results.project.entries.length, 0);
    assert.equal(shared.results.global.entries[0].content, "User prefers maple examples.");

    // A resumed or compacted agent receives a fresh context snapshot.
    const resumed = agent(project);
    await dsh.handlers.get("agent/created")({ agent: resumed, source: "resume" });
    assert.match(resumed.messages[0].content[0].text, /cedar fixtures/);
    assert.match(resumed.messages[0].content[0].text, /maple examples/);
  } finally {
    dsh.dispose();
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(project, { recursive: true, force: true });
    await rm(other, { recursive: true, force: true });
  }
});

test("DSH parses bundle skill frontmatter and keeps only supported schema fields", () => {
  const parsed = parseSkillSource([
    "---",
    "name: sample-skill",
    "description: Do a sample task.",
    "disable-model-invocation: true",
    "---",
    "",
    "# Sample",
  ].join("\n"));
  assert.deepEqual(parsed, {
    name: "sample-skill",
    description: "Do a sample task.",
    content: "\n# Sample",
    disableModelInvocation: true,
  });
  assert.equal(parseSkillSource("name: missing-description"), undefined);

  const schema = dshSchema({
    type: "object",
    properties: { limit: { type: "integer", minimum: 1, maximum: 20, default: 5 } },
    required: ["limit"],
    additionalProperties: false,
  });
  assert.deepEqual(schema, {
    type: "object",
    properties: { limit: { type: "integer", default: 5 } },
    required: ["limit"],
    additionalProperties: false,
  });
  assert.equal(contextMessage("text").role, "user");
});

test("DSH memory page service forwards scoped requests to the shared MCP tools", async () => {
  const calls = [];
  const runtime = {
    async callTool(name, args) {
      calls.push([name, args]);
      return JSON.stringify({ success: true, entries: [], revision: "revision-1" });
    },
  };
  const service = createMemoryService(runtime, "/default/project");

  const listed = await service.state({ scope: "global", limit: 999, offset: 2 });
  assert.equal(listed.ok, true);
  assert.deepEqual(calls.pop(), ["memory_recall", {
    project_dir: "/default/project",
    scope: "global",
    mode: "browse",
    limit: 20,
    offset: 2,
  }]);

  await service.state({ projectDir: "/chosen/project", scope: "project", mode: "get", entryId: "m:1" });
  assert.deepEqual(calls.pop(), ["memory_recall", {
    project_dir: "/chosen/project",
    scope: "project",
    mode: "get",
    entry_id: "m:1",
  }]);

  const added = await service.mutate({
    projectDir: "/chosen/project", scope: "project", action: "add",
    target: "user", content: "Prefer short answers.", startup: false,
  });
  assert.equal(added.ok, true);
  assert.deepEqual(calls.pop(), ["memory", {
    project_dir: "/chosen/project",
    scope: "project",
    action: "add",
    target: "user",
    confirmation: "Confirmed in DSH memory UI",
    content: "Prefer short answers.",
    startup: false,
  }]);

  const failed = await createMemoryService({
    async callTool() { throw new Error("server down"); },
  }, "/default/project").state({ scope: "project" });
  assert.equal(failed.ok, false);
  assert.match(failed.error.message, /server down/);
});
