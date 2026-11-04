#!/usr/bin/env python3
"""Load the bounded memory brief at SessionStart."""

import json
import runpy
import sys
import traceback
from pathlib import Path

runpy.run_path(str(Path(__file__).with_name("python_cache.py")))

from memory_catalog import MemoryCatalog
from runtime_paths import (
    get_data_home,
    get_global_data_home,
    get_global_memories_dir,
    get_memories_dir as resolve_memories_dir,
    prepare_global_memories_dir,
    validate_memory_scope_paths,
)


UNAVAILABLE_BRIEF = (
    "MEMORY BRIEF unavailable. If prior context matters to the task, "
    "use memory_recall for relevant details."
)


def get_memories_dir() -> Path:
    """Return the shared memory directory without reading full memory files."""
    return resolve_memories_dir()


def _load_scope(*, global_scope: bool) -> str:
    """Load one bounded brief without creating an absent memory store."""
    validate_memory_scope_paths("global" if global_scope else "project")
    memories_dir = get_global_memories_dir() if global_scope else get_memories_dir()
    has_memory_state = any(
        (memories_dir / name).exists()
        for name in (
            "MEMORY.md",
            "USER.md",
            "SUMMARY.md",
            ".summary.dirty",
            ".summary-state.json",
        )
    )
    if not has_memory_state:
        return ""

    if global_scope:
        catalog = MemoryCatalog(
            memory_dir=memories_dir,
            data_home=get_global_data_home(),
        )
    else:
        catalog = MemoryCatalog(memory_dir=memories_dir, data_home=get_data_home())
    snapshot = catalog.startup_snapshot()
    if snapshot.status != "current":
        if global_scope:
            prepare_global_memories_dir()
        snapshot = catalog.ensure_startup_snapshot()
    return snapshot.text if snapshot.status == "current" else UNAVAILABLE_BRIEF


def main():
    # Windows defaults stdout to GBK; force UTF-8 when the stream supports it.
    reconfigure = getattr(sys.stdout, "reconfigure", None)
    if reconfigure is not None:
        reconfigure(encoding="utf-8")

    contexts = []
    for scope, global_scope in (("project", False), ("global", True)):
        try:
            brief = _load_scope(global_scope=global_scope)
        except Exception:
            traceback.print_exc(file=sys.stderr)
            brief = UNAVAILABLE_BRIEF
        if brief:
            contexts.append(f"Memory scope: {scope}\n{brief}")
    context = "\n\n".join(contexts)

    output = {
        "hookSpecificOutput": {
            "hookEventName": "SessionStart",
            "additionalContext": context
        }
    }
    print(json.dumps(output, ensure_ascii=False))


def _empty_output() -> str:
    """Emit a valid (empty) SessionStart payload, used if main() fails."""
    return json.dumps(
        {"hookSpecificOutput": {"hookEventName": "SessionStart", "additionalContext": ""}},
        ensure_ascii=False,
    )


if __name__ == "__main__":
    # Self-safe: a hook crash must still return valid SessionStart JSON so the
    # session can start. This replaces the POSIX-only `2>/dev/null || echo`
    # shell fallback that previously lived in hooks.json (which doesn't
    # translate to Windows cmd).
    try:
        main()
    except Exception:
        traceback.print_exc(file=sys.stderr)
        print(_empty_output())
