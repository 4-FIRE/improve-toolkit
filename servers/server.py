#!/usr/bin/env python3
"""
MCP Server for Improve Toolkit - stdio protocol

Exposes persistent memory curation and recall via stdio transport.
"""

import os
import runpy
import subprocess
import sys
from pathlib import Path

PLUGIN_DIR = Path(__file__).parent
SCRIPTS_DIR = PLUGIN_DIR.parent / "scripts"
sys.path.insert(0, str(PLUGIN_DIR))
sys.path.insert(0, str(SCRIPTS_DIR))

runpy.run_path(str(SCRIPTS_DIR / "python_cache.py"))

IS_WINDOWS = sys.platform == "win32"
REQUIREMENTS_LOCK = PLUGIN_DIR / "requirements.lock"
LOCAL_VENV_FALLBACK = PLUGIN_DIR / ".venv"

from venv_cache import ensure_runtime_venv


def re_exec_into_venv(venv_python):
    """Run this server under the venv interpreter; never returns.

    On POSIX, os.execv replaces the process in place. On Windows, os.execv
    spawns a child while the parent keeps running, which severs the stdio
    pipes the MCP host speaks over — so instead spawn the venv python as a
    child with inherited stdio handles and wait. The host talks to the child
    directly through those inherited pipes.

    Running under the venv interpreter is required on Windows because mcp's
    transitive dep pywin32 registers its pywintypes DLL onto the search path
    only via a .pth that runs at venv-interpreter startup; the parent (system)
    Python cannot load it, and importing mcp from site-packages prepended to
    the parent's sys.path fails with `No module named 'pywintypes'`.
    """
    argv = [str(venv_python), __file__, *sys.argv[1:]]
    if IS_WINDOWS:
        proc = subprocess.Popen(
            argv,
            stdin=sys.stdin,
            stdout=sys.stdout,
            stderr=sys.stderr,
        )
        sys.exit(proc.wait())
    else:
        os.execv(str(venv_python), argv)


# An inherited virtualenv may belong to another extension and lack our pins.
# Always resolve our runtime; compare prefixes, not executable symlinks, since
# distinct virtualenvs can point to the same base Python binary.
if __name__ == "__main__":
    _venv_python = ensure_runtime_venv(REQUIREMENTS_LOCK, LOCAL_VENV_FALLBACK)
    if Path(sys.prefix).resolve() != _venv_python.parent.parent.resolve():
        re_exec_into_venv(_venv_python)

import asyncio
import json

from mcp.server import Server
from mcp.types import Tool, TextContent

from memory import (
    MEMORY_RECALL_SCHEMA,
    MEMORY_SCHEMA,
    MemoryStore,
    mutate_memory,
    recall_memory,
)
from runtime_paths import (
    get_host, get_project_dir, get_memories_dir, prepare_data_home,
    get_global_data_home, prepare_global_memories_dir,
)
from memory_catalog import MemoryCatalogError
from transport import stdio_server

app = Server("improve")

memory_stores = {}


def resolve_project_dir(arguments: dict) -> Path:
    """Resolve and validate the workspace root used by a stateful tool call."""
    raw_project_dir = arguments.get("project_dir")
    if not raw_project_dir:
        if get_host() in {"codex", "dsh", "antigravity"}:
            raise ValueError(
                "project_dir is required when Improve Toolkit runs under "
                "Codex, DSH, or Antigravity. Pass the absolute current workspace root."
            )
        return get_project_dir().resolve()

    project_dir = Path(raw_project_dir).expanduser()
    if not project_dir.is_absolute():
        raise ValueError("project_dir must be an absolute path.")
    project_dir = project_dir.resolve()
    if not project_dir.is_dir():
        raise ValueError(f"project_dir does not exist or is not a directory: {project_dir}")
    return project_dir


def get_memory_store(project_dir: Path, scope: str = "project") -> MemoryStore:
    """Return a store with stable scope, storage and audit paths."""
    if scope == "global":
        data_home = get_global_data_home().resolve()
        memory_dir = prepare_global_memories_dir(project_dir).resolve()
    elif scope == "project":
        data_home = prepare_data_home(project_dir).resolve()
        memory_dir = get_memories_dir(project_dir).resolve()
    else:
        raise ValueError("scope must be project or global.")
    key = (scope, memory_dir, data_home)
    store = memory_stores.get(key)
    if store is None:
        store = MemoryStore(
            data_home=data_home, memory_dir=memory_dir,
            scope=scope,
        )
        memory_stores[key] = store
    return store


def recall_scopes(project_dir: Path, scope: str, arguments: dict) -> str:
    """Read scopes independently; one unavailable store must not hide the other."""
    results = {}
    for selected in (("project", "global") if scope == "all" else (scope,)):
        try:
            store = get_memory_store(project_dir, selected)
            result = recall_memory(
                query=arguments.get("query", ""),
                target=arguments.get("target", "all"),
                limit=arguments.get("limit", 5),
                mode=arguments.get("mode", "relevant"),
                entry_id=arguments.get("entry_id"),
                offset=arguments.get("offset", 0),
                expected_revision=arguments.get("expected_revision"),
                store=store,
            )
            data = json.loads(result)
        except (MemoryCatalogError, ValueError, OSError, TimeoutError) as exc:
            data = {
                "success": False, "error": str(exc),
                "code": getattr(exc, "code", "RECALL_FAILED"),
                "retryable": getattr(exc, "retryable", isinstance(exc, (OSError, TimeoutError))),
                "committed": getattr(exc, "committed", False),
            }
        if not data.get("success"):
            data["scope"] = selected
            result = json.dumps(data, ensure_ascii=False)
        if scope != "all":
            return result
        results[selected] = data

    payload = {
        "success": all(item.get("success") for item in results.values()),
        "scope": "all", "results": results, "returned_chars": 0,
    }
    while True:
        serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        if payload["returned_chars"] == len(serialized):
            return serialized
        payload["returned_chars"] = len(serialized)


@app.list_tools()
async def list_tools():
    return [
        Tool(
            name="memory",
            description=MEMORY_SCHEMA["description"],
            inputSchema=MEMORY_SCHEMA["parameters"],
        ),
        Tool(
            name="memory_recall",
            description=MEMORY_RECALL_SCHEMA["description"],
            inputSchema=MEMORY_RECALL_SCHEMA["parameters"],
        ),
    ]


@app.call_tool()
async def call_tool(name: str, arguments: dict):
    if name in ("memory", "memory_recall"):
        schema = MEMORY_SCHEMA if name == "memory" else MEMORY_RECALL_SCHEMA
        unknown = set(arguments) - set(schema["parameters"]["properties"])
        if unknown:
            error = json.dumps({
                "success": False, "code": "INVALID_REQUEST",
                "error": "Unsupported fields: " + ", ".join(sorted(unknown)),
                "retryable": False, "committed": False,
            })
            return [TextContent(type="text", text=error)]
        try:
            scope = arguments.get("scope", "project" if name == "memory" else "all")
            allowed = ("project", "global") if name == "memory" else ("project", "global", "all")
            if scope not in allowed:
                raise MemoryCatalogError("INVALID_REQUEST", f"scope must be one of {allowed}.")
            if scope == "all" and (
                arguments.get("mode") == "get" or arguments.get("entry_id") is not None
                or arguments.get("offset", 0) != 0
                or arguments.get("expected_revision") is not None
            ):
                raise MemoryCatalogError(
                    "INVALID_REQUEST", "Select project or global scope for get or continuation.",
                )
            project_dir = resolve_project_dir(arguments)
            if name == "memory_recall":
                return [TextContent(type="text", text=recall_scopes(project_dir, scope, arguments))]
            store = get_memory_store(project_dir, scope)
        except MemoryCatalogError as exc:
            error = json.dumps({
                "success": False, "error": str(exc), "code": exc.code,
                "retryable": exc.retryable, "committed": exc.committed,
            }, ensure_ascii=False)
            return [TextContent(type="text", text=error)]
        except (ValueError, OSError, TimeoutError) as exc:
            error = json.dumps({"success": False, "error": str(exc)}, ensure_ascii=False)
            return [TextContent(type="text", text=error)]

    if name == "memory":
        result = mutate_memory(
            action=arguments.get("action", ""),
            target=arguments.get("target", "memory"),
            content=arguments.get("content"),
            entry_id=arguments.get("entry_id"),
            expected_revision=arguments.get("expected_revision"),
            startup=arguments.get("startup"),
            confirmation=arguments.get("confirmation"),
            store=store,
        )
        return [TextContent(type="text", text=result)]

    return [TextContent(type="text", text=json.dumps({"error": f"Unknown tool: {name}"}, ensure_ascii=False))]


def main():
    asyncio.run(run_server())


async def run_server():
    async with stdio_server() as (read_stream, write_stream):
        await app.run(read_stream, write_stream, app.create_initialization_options())


if __name__ == "__main__":
    main()
