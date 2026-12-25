# Repository Guidelines

## Core principles and scope

- **KISS / DRY / YAGNI**: Choose the simplest readable solution that solves the problem correctly and optimize only with evidence. Centralize duplicate implementations of the same rule in the owning module, without merging logic that changes for different reasons. Implement only current requirements; introduce abstractions or adapters only when a real extension or replacement need exists.
- Change code only for explicit requirements, existing contracts or demonstrated issues. Reject patch-style fixes; use the smallest sufficient solution. Keep small changes within the existing structure, remove dead code within the change scope, and when replacing internal interfaces migrate all callers and tests together and remove obsolete entry points.
- Verify synthetic counterexamples against real call paths, interface contracts or representative data so their premises hold in the target environment. When reviewing or investigating issues, state the trigger, reachability, expected behavior, actual behavior and impact, distinguishing new regressions from pre-existing issues.
- Normalize external data at existing boundaries or new external integrations so core logic accepts only the agreed format. Fail fast on missing required fields or contract violations; do not guess fallback values or add redundant compatibility paths.

## Project Structure & Module Organization

Improve Toolkit is one plugin shared by Codex, Claude Code, pi, DSH, and
Antigravity. Host metadata lives in `.codex-plugin/`, `.claude-plugin/`,
`.antigravity-plugin/`, `.mcp.json`, `mcp_config.json`, `hooks.json`,
`codex-marketplace/`, and `package.json`. Keep shared behavior host-neutral:

- `skills/` contains the bundled `SKILL.md` workflows.
- `hooks/hooks.json` registers the shared `SessionStart` hooks for Codex and
  Claude Code; root `hooks.json` registers the Antigravity `SessionStart` hook
  (`scripts/agy_session_start.py`), and root `mcp_config.json` registers the
  shared MCP server for Antigravity (currently macOS/Linux).
- `extensions/improve.ts` connects pi events and tools to the same Python hooks
  and MCP service. `package.json` declares pi resources; `npm test` exercises
  the adapter against real Python processes in temporary projects.
- `dsh/` is the DSH bundle declared by `package.json` `dsh.bundle.patch`.
  `dsh/index.js` registers the same `memory` tools and skills as native DSH
  tools and runtime skills, and injects the shared SessionStart context from
  `agent/created`. It also provides the `improveMemory` Typert Remote service
  used by `dsh/client.js`, the Web UI page registered in `sidebar.panellist`
  and `main`. `dsh/locale/` and `dsh/icon.svg` supply display metadata.
- `scripts/` contains standard-library-only hook, path, locking, and
  virtual-environment utilities. Unit tests live in `scripts/tests/`.
- `servers/` contains the stdio MCP server, the `memory` tool, integration
  tests, launchers, and exact dependency pins.

Project runtime data lives under
`.improve-toolkit/{memories,logs,workbench}` in the consuming project; existing
project path overrides remain unchanged. Global memory defaults to
`~/.improve-toolkit/global/memories` (`IMPROVE_GLOBAL_MEMORY_DIR` overrides that memory
path). Global state and logs live under `~/.improve-toolkit/global`, independently of
project paths. Global memory is local to the same OS user and machine and is
shared across projects and hosts; project memory is not automatically moved there.

By default the plugin writes a nested `.gitignore` that ignores the entire
project runtime directory — including its own `.gitignore` file — so
`.improve-toolkit/` is invisible to git and project memory is local-only, not
synced. The ignore file is recreated at every session start. Projects can opt
back into version-controlled project memory with `IMPROVE_TRACK_MEMORIES=1`;
this does not sync global memory.

## Build, Test, and Development Commands

```bash
python scripts/run_tests.py
python servers/test_tools.py
servers/.venv/bin/python servers/test_mcp_protocol.py
python /path/to/plugin-creator/scripts/validate_plugin.py .
agy plugin validate .
npm ci
npm test
```

Choose checks for the changed surface: the first command covers shared scripts
and hooks; `test_tools.py` covers MCP memory behavior and creates `servers/.venv`
when needed; the protocol test covers launcher, tool discovery and stdio calls;
the final command checks Codex plugin metadata and both Node adapters (pi and
DSH). Skill prose changes need resource and reference checks, plus a
representative trial when behavior changes matter.

Run one unit file directly while iterating, for example
`python scripts/tests/test_runtime_paths.py`.

## Coding Style & Naming Conventions

Target Python 3.10+, use four-space indentation, `snake_case` functions,
`PascalCase` classes, type hints for new public helpers, and `pathlib.Path` for
filesystem work. Keep `scripts/` free of third-party imports; MCP-only
dependencies belong in `servers/requirements.lock` and `servers/pyproject.toml`
with identical exact pins. Maintain POSIX launchers and their `.cmd`
counterparts together. Preserve each JSON file's existing formatting.

## Testing Guidelines

Tests use plain functions named `test_*` with built-in `assert`; no pytest
runner is required. Add behavioral coverage beside related script tests and MCP
integration cases to `servers/test_tools.py`.

Do not test the wording, headings, section order, or layout of prompts, documents, skills, or UI labels.
Remove existing checks of this kind; do not update them to match new prose.
Test observable behavior, concrete risks, protocol fields, resource references, and file operations instead.
During refactors, verify new code against the existing test suite first and do not weaken existing tests to mask behavior changes.
Assertions on memory fixture data may check transfer, filtering, or storage behavior.

Use temporary directories and patched environments
so tests never mutate real project memory or trigger real external side effects. Run relevant checks and fix failures
caused by the change within the existing task authorization. Once checks pass,
repeat or broaden them only for new changes, failures or unresolved concerns.

## Documentation

- Update affected docs in place with code changes, removing obsolete text and keeping links valid. Do not add patch docs, phase plans, acceptance logs, test-count ledgers or troubleshooting diaries.
- Keep `README.md` focused on product positioning, setup and a minimal example; do not update user docs for internal details or changes unless needed.

## Commit & Pull Request Guidelines

History follows concise Conventional Commit prefixes such as `feat:`, `fix:`,
`refactor:`, `chore:`, and `style:`. Keep commits focused and imperative. Pull
requests should explain behavior changes for every host, list commands run,
link relevant issues, and call out storage or compatibility risks.
Screenshots are only useful for visible host UI changes.

## Configuration & Release Notes

Document new `IMPROVE_*` overrides and avoid committing logs, caches, virtual
environments, or secrets. Release version bumps must stay synchronized across
`.codex-plugin/plugin.json`, `.claude-plugin/plugin.json`,
`.antigravity-plugin/plugin.json`, `package.json`, and `package-lock.json`.
`CLAUDE.md` links here; edit this file as the single contributor-guide source.
