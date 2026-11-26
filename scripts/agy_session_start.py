#!/usr/bin/env python3
"""Antigravity SessionStart hook adapter for Improve Toolkit."""

from __future__ import annotations

import json
import os
import runpy
import sys
import traceback
from pathlib import Path
from typing import Any

runpy.run_path(str(Path(__file__).with_name("python_cache.py")))

import load_memory
import session_context


def _read_stdin_payload() -> dict[str, Any]:
    """Read and parse Antigravity's JSON hook payload from stdin."""
    try:
        raw = sys.stdin.read()
    except OSError:
        traceback.print_exc(file=sys.stderr)
        return {}
    if not raw or not raw.strip():
        return {}
    try:
        data = json.loads(raw)
    except ValueError:
        traceback.print_exc(file=sys.stderr)
        return {}
    return data if isinstance(data, dict) else {}


def resolve_hook_project_dir(payload: dict[str, Any]) -> Path | None:
    """Resolve the session's workspace directory without falling back to plugin cwd.

    Antigravity runs command hooks with the plugin root as the process cwd and
    passes the agent's workspace via ``cwd`` and ``workspacePaths`` on stdin.
    """
    candidates: list[str] = []
    explicit = os.environ.get("IMPROVE_PROJECT_DIR", "").strip()
    if explicit:
        candidates.append(explicit)

    hook_cwd = payload.get("cwd")
    if isinstance(hook_cwd, str) and hook_cwd.strip():
        candidates.append(hook_cwd.strip())

    workspace_paths = payload.get("workspacePaths")
    if isinstance(workspace_paths, list):
        for entry in workspace_paths:
            if isinstance(entry, str) and entry.strip():
                candidates.append(entry.strip())

    for raw in candidates:
        candidate = Path(raw).expanduser()
        try:
            if candidate.is_dir():
                return candidate
        except OSError:
            continue
    return None


def build_response(payload: dict[str, Any]) -> dict[str, Any]:
    """Build Antigravity SessionStart injectSteps output for the given stdin payload."""
    project_dir = resolve_hook_project_dir(payload)
    previous_host = os.environ.get("IMPROVE_HOST")
    previous_project = os.environ.get("IMPROVE_PROJECT_DIR")
    os.environ["IMPROVE_HOST"] = "antigravity"
    if project_dir is not None:
        os.environ["IMPROVE_PROJECT_DIR"] = str(project_dir)

    try:
        has_project = project_dir is not None
        try:
            guidance = session_context.build_message(prepare_project=has_project).strip()
        except Exception:
            traceback.print_exc(file=sys.stderr)
            guidance = session_context.build_message(prepare_project=False).strip()

        brief = load_memory.build_context(include_project=has_project).strip()
        sections = [section for section in (guidance, brief) if section]
        combined = "\n\n".join(sections)
        if not combined:
            return {"injectSteps": []}
        return {
            "injectSteps": [
                {
                    "systemMessage": {
                        "systemMessage": combined,
                    }
                }
            ]
        }
    finally:
        if previous_host is None:
            os.environ.pop("IMPROVE_HOST", None)
        else:
            os.environ["IMPROVE_HOST"] = previous_host
        if previous_project is None:
            os.environ.pop("IMPROVE_PROJECT_DIR", None)
        else:
            os.environ["IMPROVE_PROJECT_DIR"] = previous_project


def main() -> None:
    reconfigure = getattr(sys.stdout, "reconfigure", None)
    if reconfigure is not None:
        reconfigure(encoding="utf-8")

    payload = _read_stdin_payload()
    output = build_response(payload)
    print(json.dumps(output, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        traceback.print_exc(file=sys.stderr)
        print(json.dumps({"injectSteps": []}, ensure_ascii=False))
