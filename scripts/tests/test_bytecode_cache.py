#!/usr/bin/env python3
"""Run both hooks from a clean copy and check their bytecode destinations."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


SCRIPTS = Path(__file__).resolve().parent.parent


def test_hook_bytecode_cache() -> None:
    for mode in (
        "default", "prefix_env", "prefix_flag", "disabled_env", "disabled_flag",
        "unavailable", "broken_override",
    ):
        with tempfile.TemporaryDirectory(prefix="hook_bytecode_") as temp_dir:
            root = Path(temp_dir).resolve()
            scripts = root / "plugin with spaces"
            scripts.mkdir()
            for source in SCRIPTS.glob("*.py"):
                shutil.copy2(source, scripts / source.name)
            env = {
                key: value for key, value in os.environ.items()
                if not key.startswith("IMPROVE_")
                and key not in ("PYTHONPYCACHEPREFIX", "PYTHONDONTWRITEBYTECODE", "PYTHONPATH")
            }
            env.update(
                IMPROVE_PROJECT_DIR=str(root), IMPROVE_CACHE_DIR=str(root / "cache"),
                HOME=str(root / "home"), USERPROFILE=str(root / "home"),
                IMPROVE_GLOBAL_MEMORY_DIR=str(root / "global-memory"),
            )
            prefix = root / "cache" / "pycache"
            args = []
            if mode.startswith("prefix_"):
                prefix = root / "explicit cache"
                if mode == "prefix_env":
                    env["PYTHONPYCACHEPREFIX"] = str(prefix)
                else:
                    args = ["-X", f"pycache_prefix={prefix}"]
            elif mode == "disabled_env":
                env["PYTHONDONTWRITEBYTECODE"] = "1"
            elif mode == "disabled_flag":
                args = ["-B"]
            elif mode == "unavailable":
                (root / "cache").write_text("Blocks cache creation", encoding="utf-8")
            elif mode == "broken_override":
                env["IMPROVE_CACHE_DIR"] = "~improve-toolkit-no-such-user/cache"
            for hook in ("session_context.py", "load_memory.py"):
                result = subprocess.run(
                    [sys.executable, *args, str(scripts / hook)], cwd=root, env=env,
                    capture_output=True, text=True, encoding="utf-8", check=True,
                )
                assert json.loads(result.stdout)["hookSpecificOutput"]["hookEventName"] == "SessionStart"
            assert not list(scripts.rglob("__pycache__")), mode
            assert not list(scripts.rglob("*.pyc")), mode
            if mode.startswith("disabled_") or mode in ("unavailable", "broken_override"):
                assert not prefix.exists(), mode
            else:
                for module in ("runtime_paths", "memory_catalog"):
                    assert list(prefix.rglob(f"{module}.*.pyc")), (mode, module)
            if mode.startswith("prefix_"):
                assert not (root / "cache").exists(), mode


if __name__ == "__main__":
    test_hook_bytecode_cache()
    print("  PASS  test_hook_bytecode_cache")
