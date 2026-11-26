#!/usr/bin/env python3
"""Behavior tests for the Antigravity SessionStart adapter and plugin config."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from functools import wraps
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = ROOT / "scripts"
SCRIPT = SCRIPTS_DIR / "agy_session_start.py"
RUN_HOOK = SCRIPTS_DIR / "run_hook"

sys.path.insert(0, str(SCRIPTS_DIR))
from memory_catalog import MemoryCatalog, MemoryChange


def isolated_global_home(test):
    """Isolate every test from the user's real global memory store."""
    @wraps(test)
    def wrapped():
        with tempfile.TemporaryDirectory(prefix="agy_home_") as home:
            env = {
                "HOME": home,
                "USERPROFILE": home,
                "IMPROVE_GLOBAL_MEMORY_DIR": "",
            }
            with patch.object(Path, "home", return_value=Path(home)), patch.dict(os.environ, env):
                return test()
    return wrapped


def _clean_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    env = dict(os.environ)
    for key in (
        "PLUGIN_ROOT",
        "PLUGIN_DATA",
        "IMPROVE_HOST",
        "IMPROVE_PROJECT_DIR",
        "IMPROVE_DATA_DIR",
        "IMPROVE_MEMORY_DIR",
        "CLAUDE_PROJECT_DIR",
        "CODEX_HOME",
    ):
        env.pop(key, None)
    if extra:
        env.update(extra)
    return env


def _run_agy_hook(
    *,
    process_cwd: Path,
    stdin_text: str,
    env: dict[str, str] | None = None,
    use_launcher: bool = False,
) -> dict:
    command = (
        [str(RUN_HOOK), "agy_session_start.py"]
        if use_launcher and os.name != "nt"
        else [sys.executable, str(SCRIPT)]
    )
    result = subprocess.run(
        command,
        input=stdin_text,
        cwd=process_cwd,
        env=_clean_env(env),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(result.stdout)


def _seed_memory(data_home: Path, *, target: str, content: str) -> None:
    catalog = MemoryCatalog(memory_dir=data_home / "memories", data_home=data_home)
    catalog.apply(MemoryChange(action="add", target=target, content=content))


def test_cwd_from_stdin_prepares_project_and_avoids_plugin_dir() -> None:
    with tempfile.TemporaryDirectory(prefix="agy_cwd_") as tmp:
        root = Path(tmp)
        plugin_dir = root / "plugin"
        workspace = root / "workspace"
        plugin_dir.mkdir()
        workspace.mkdir()

        _seed_memory(
            workspace / ".improve-toolkit",
            target="memory",
            content="Project fact for Antigravity\nPROJECT-FULL-DETAIL",
        )
        _seed_memory(
            Path.home() / ".improve-toolkit" / "global",
            target="user",
            content="Global preference for Antigravity\nGLOBAL-FULL-DETAIL",
        )

        payload = json.dumps({
            "conversationId": "conv-1",
            "cwd": str(workspace),
            "workspacePaths": [str(workspace)],
            "hookEventName": "SessionStart",
        })
        output = _run_agy_hook(
            process_cwd=plugin_dir,
            stdin_text=payload,
            env={"PLUGIN_ROOT": str(plugin_dir), "PLUGIN_DATA": str(root / "plugin-data")},
            use_launcher=True,
        )

        assert not (plugin_dir / ".improve-toolkit").exists()
        assert (workspace / ".improve-toolkit" / ".gitignore").is_file()
        steps = output["injectSteps"]
        assert isinstance(steps, list) and len(steps) == 1
        message = steps[0]["systemMessage"]["systemMessage"]
        assert "Project fact for Antigravity" in message
        assert "Global preference for Antigravity" in message
        assert "PROJECT-FULL-DETAIL" not in message
        assert "GLOBAL-FULL-DETAIL" not in message


def test_workspace_paths_fallback_when_cwd_absent() -> None:
    with tempfile.TemporaryDirectory(prefix="agy_ws_") as tmp:
        root = Path(tmp)
        plugin_dir = root / "plugin"
        workspace = root / "workspace"
        plugin_dir.mkdir()
        workspace.mkdir()

        _seed_memory(
            workspace / ".improve-toolkit",
            target="memory",
            content="WorkspacePaths fallback fact\nHIDDEN-BODY",
        )

        payload = json.dumps({
            "workspacePaths": [str(workspace)],
            "hookEventName": "SessionStart",
        })
        output = _run_agy_hook(process_cwd=plugin_dir, stdin_text=payload)

        assert not (plugin_dir / ".improve-toolkit").exists()
        assert (workspace / ".improve-toolkit" / ".gitignore").is_file()
        message = output["injectSteps"][0]["systemMessage"]["systemMessage"]
        assert "WorkspacePaths fallback fact" in message
        assert "HIDDEN-BODY" not in message


def test_missing_or_invalid_stdin_loads_global_without_touching_plugin_dir() -> None:
    with tempfile.TemporaryDirectory(prefix="agy_no_ws_") as tmp:
        root = Path(tmp)
        plugin_dir = root / "plugin"
        plugin_dir.mkdir()

        _seed_memory(
            Path.home() / ".improve-toolkit" / "global",
            target="user",
            content="Global fact without workspace\nHIDDEN-GLOBAL-BODY",
        )

        for raw_stdin in ("", "{not-json", json.dumps({"cwd": str(root / "missing-dir")})):
            output = _run_agy_hook(process_cwd=plugin_dir, stdin_text=raw_stdin)
            assert not (plugin_dir / ".improve-toolkit").exists()
            steps = output["injectSteps"]
            assert isinstance(steps, list) and len(steps) == 1
            message = steps[0]["systemMessage"]["systemMessage"]
            assert "Global fact without workspace" in message
            assert "HIDDEN-GLOBAL-BODY" not in message


def test_inherited_claude_project_dir_does_not_override_stdin_cwd() -> None:
    with tempfile.TemporaryDirectory(prefix="agy_override_") as tmp:
        root = Path(tmp)
        plugin_dir = root / "plugin"
        other_project = root / "other"
        workspace = root / "workspace"
        for directory in (plugin_dir, other_project, workspace):
            directory.mkdir()

        _seed_memory(
            other_project / ".improve-toolkit",
            target="memory",
            content="Other project fact",
        )
        _seed_memory(
            workspace / ".improve-toolkit",
            target="memory",
            content="Target Antigravity workspace fact",
        )

        payload = json.dumps({"cwd": str(workspace), "hookEventName": "SessionStart"})
        output = _run_agy_hook(
            process_cwd=plugin_dir,
            stdin_text=payload,
            env={"CLAUDE_PROJECT_DIR": str(other_project)},
        )
        message = output["injectSteps"][0]["systemMessage"]["systemMessage"]
        assert "Target Antigravity workspace fact" in message
        assert "Other project fact" not in message
        assert not (plugin_dir / ".improve-toolkit").exists()


def test_antigravity_manifest_hooks_and_mcp_config_references() -> None:
    manifest = json.loads((ROOT / ".antigravity-plugin" / "plugin.json").read_text(encoding="utf-8"))
    package_meta = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    assert manifest["name"] == "improve-toolkit"
    assert manifest["version"] == package_meta["version"]
    assert (ROOT / manifest["logo"]).is_file()

    hooks = json.loads((ROOT / "hooks.json").read_text(encoding="utf-8"))
    handlers = hooks["improve-toolkit"]["SessionStart"]
    assert isinstance(handlers, list) and len(handlers) == 1
    assert handlers[0]["type"] == "command"
    assert "agy_session_start.py" in handlers[0]["command"]
    assert (ROOT / "scripts" / "run_hook").is_file()
    assert (ROOT / "scripts" / "agy_session_start.py").is_file()

    mcp_config = json.loads((ROOT / "mcp_config.json").read_text(encoding="utf-8"))
    server = mcp_config["mcpServers"]["improve"]
    assert "${PLUGIN_ROOT}" not in server["command"]
    assert server["cwd"] == "${PLUGIN_ROOT}"
    assert server["env"]["IMPROVE_HOST"] == "antigravity"
    assert "startup_timeout_sec" not in server
    assert (ROOT / server["command"].lstrip("./")).is_file()


for _name, _test in list(globals().items()):
    if _name.startswith("test_") and callable(_test):
        globals()[_name] = isolated_global_home(_test)


ALL_TESTS = [
    test_cwd_from_stdin_prepares_project_and_avoids_plugin_dir,
    test_workspace_paths_fallback_when_cwd_absent,
    test_missing_or_invalid_stdin_loads_global_without_touching_plugin_dir,
    test_inherited_claude_project_dir_does_not_override_stdin_cwd,
    test_antigravity_manifest_hooks_and_mcp_config_references,
]


def main() -> None:
    passed = 0
    failed = 0
    for test in ALL_TESTS:
        try:
            test()
            print(f"  PASS  {test.__name__}")
            passed += 1
        except Exception as exc:
            print(f"  FAIL  {test.__name__}: {exc}")
            failed += 1
    print(f"\n{passed} passed, {failed} failed, {passed + failed} total")
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
