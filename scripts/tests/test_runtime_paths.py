#!/usr/bin/env python3
"""Tests for shared Improve Toolkit runtime paths."""

import json
import os
import sys
import tempfile
from functools import wraps
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from runtime_paths import (
    RUNTIME_GITIGNORE_LOCAL,
    RUNTIME_GITIGNORE_TRACKED,
    get_data_home,
    get_global_data_home,
    get_global_memories_dir,
    prepare_global_memories_dir,
    get_host,
    get_memories_dir,
    get_project_dir,
    prepare_data_home,
)


def isolated_global_home(test):
    """Keep every test independent of the user's global memory directory."""
    @wraps(test)
    def wrapped():
        with tempfile.TemporaryDirectory(prefix="rp_home_") as home:
            with patch.object(Path, "home", return_value=Path(home)), patch.dict(
                os.environ, {"HOME": home, "USERPROFILE": home, "IMPROVE_GLOBAL_MEMORY_DIR": ""},
            ):
                return test()
    return wrapped


def test_claude_defaults():
    with tempfile.TemporaryDirectory(prefix="rp_claude_") as workdir:
        env = {
            "CLAUDE_PROJECT_DIR": workdir,
        }
        with patch.dict(os.environ, env, clear=True):
            project = Path(workdir)
            assert get_host() == "claude"
            assert get_project_dir() == project
            assert get_data_home() == project / ".improve-toolkit"
            assert get_memories_dir() == project / ".improve-toolkit" / "memories"


def test_codex_defaults():
    with tempfile.TemporaryDirectory(prefix="rp_codex_") as workdir:
        env = {
            "IMPROVE_HOST": "codex",
            "IMPROVE_PROJECT_DIR": workdir,
        }
        with patch.dict(os.environ, env, clear=True):
            project = Path(workdir)
            assert get_host() == "codex"
            assert get_project_dir() == project
            assert get_data_home() == project / ".improve-toolkit"
            assert get_memories_dir() == project / ".improve-toolkit" / "memories"


def test_dsh_defaults():
    with tempfile.TemporaryDirectory(prefix="rp_dsh_") as workdir:
        env = {
            "IMPROVE_HOST": "dsh",
            "IMPROVE_PROJECT_DIR": workdir,
            "CLAUDE_PROJECT_DIR": "/other-project",
        }
        with patch.dict(os.environ, env, clear=True):
            project = Path(workdir)
            assert get_host() == "dsh"
            assert get_project_dir() == project
            assert get_data_home() == project / ".improve-toolkit"
            assert get_memories_dir() == project / ".improve-toolkit" / "memories"


def test_pi_overrides_inherited_host_environment():
    with tempfile.TemporaryDirectory(prefix="rp_pi_") as workdir:
        env = {
            "IMPROVE_HOST": "pi",
            "IMPROVE_PROJECT_DIR": workdir,
            "CLAUDE_PROJECT_DIR": "/other-project",
            "PLUGIN_ROOT": "/codex-plugin",
        }
        with patch.dict(os.environ, env, clear=True):
            assert get_host() == "pi"
            assert get_project_dir() == Path(workdir)
            assert get_memories_dir() == Path(workdir) / ".improve-toolkit" / "memories"


def test_antigravity_defaults():
    with tempfile.TemporaryDirectory(prefix="rp_agy_") as workdir:
        project = Path(workdir)
        with patch.dict(os.environ, {
            "IMPROVE_HOST": "antigravity",
            "IMPROVE_PROJECT_DIR": workdir,
            "CLAUDE_PROJECT_DIR": "/other-project",
            "PLUGIN_ROOT": "/agy-plugin",
        }, clear=True):
            assert get_host() == "antigravity"
            assert get_project_dir() == project
            assert get_data_home() == project / ".improve-toolkit"
            assert get_memories_dir() == project / ".improve-toolkit" / "memories"

        with patch.dict(os.environ, {
            "PLUGIN_ROOT": "/agy-plugin",
            "PLUGIN_DATA": "/agy-plugin-data",
        }, clear=True):
            assert get_host() == "antigravity"

        with patch.dict(os.environ, {
            "PLUGIN_ROOT": "/codex-plugin",
            "PLUGIN_DATA": "/some-data",
            "CODEX_HOME": "/codex-home",
        }, clear=True):
            assert get_host() == "codex"


def test_codex_plugin_root_detection():
    with tempfile.TemporaryDirectory(prefix="rp_plugin_") as workdir:
        env = {
            "PLUGIN_ROOT": "/plugin",
        }
        with patch.dict(os.environ, env, clear=True):
            original_cwd = Path.cwd()
            try:
                os.chdir(workdir)
                assert get_host() == "codex"
                project = Path(workdir).resolve()
                assert get_project_dir() == project
                assert get_data_home() == project / ".improve-toolkit"
                assert get_memories_dir() == project / ".improve-toolkit" / "memories"
            finally:
                os.chdir(original_cwd)


def test_path_overrides():
    env = {
        "IMPROVE_HOST": "codex",
        "IMPROVE_PROJECT_DIR": "/project",
        "IMPROVE_DATA_DIR": "/custom/data",
    }
    with patch.dict(os.environ, env, clear=True):
        assert get_project_dir() == Path("/project")
        assert get_data_home() == Path("/custom/data")
        assert get_memories_dir() == Path("/custom/data/memories")


def test_memory_override():
    env = {
        "IMPROVE_PROJECT_DIR": "/project",
        "IMPROVE_MEMORY_DIR": "/shared/memory",
    }
    with patch.dict(os.environ, env, clear=True):
        assert get_memories_dir() == Path("/shared/memory")


def test_prepare_data_home_creates_local_gitignore():
    with tempfile.TemporaryDirectory(prefix="rp_prepare_") as workdir:
        env = {"IMPROVE_PROJECT_DIR": workdir}
        data_home = Path(workdir) / ".improve-toolkit"
        data_home.mkdir()
        ignore_path = data_home / ".gitignore"
        ignore_path.write_text("# user rule\n/custom/\n", encoding="utf-8")

        with patch.dict(os.environ, env, clear=True):
            assert prepare_data_home() == data_home
            first = ignore_path.read_text(encoding="utf-8")
            prepare_data_home()
            second = ignore_path.read_text(encoding="utf-8")

        assert first == second
        assert "# user rule" in first
        assert "/custom/" in first
        lines = first.splitlines()
        for line in RUNTIME_GITIGNORE_LOCAL:
            assert line in lines
        assert "*" in lines
        assert "!.gitignore" not in lines
        assert "/memories/" not in lines
        assert ".improve-toolkit/" not in lines


def test_prepare_data_home_track_memories_override():
    with tempfile.TemporaryDirectory(prefix="rp_track_") as workdir:
        env = {"IMPROVE_PROJECT_DIR": workdir, "IMPROVE_TRACK_MEMORIES": "1"}
        with patch.dict(os.environ, env, clear=True):
            data_home = prepare_data_home()
            lines = (data_home / ".gitignore").read_text(encoding="utf-8").splitlines()

        assert "*" not in lines
        assert "/workbench/" in lines
        assert "/memories/*.lock" in lines
        for line in RUNTIME_GITIGNORE_TRACKED:
            assert line in lines


def test_prepare_data_home_switches_between_modes():
    with tempfile.TemporaryDirectory(prefix="rp_switch_") as workdir:
        ignore_path = Path(workdir) / ".improve-toolkit" / ".gitignore"

        with patch.dict(os.environ, {"IMPROVE_PROJECT_DIR": workdir}, clear=True):
            prepare_data_home()
            lines = ignore_path.read_text(encoding="utf-8").splitlines()
        assert "*" in lines
        assert "!.gitignore" not in lines

        with patch.dict(
            os.environ,
            {"IMPROVE_PROJECT_DIR": workdir, "IMPROVE_TRACK_MEMORIES": "1"},
            clear=True,
        ):
            prepare_data_home()
            lines = ignore_path.read_text(encoding="utf-8").splitlines()
        assert "*" not in lines
        assert "/workbench/" in lines

        with patch.dict(os.environ, {"IMPROVE_PROJECT_DIR": workdir}, clear=True):
            prepare_data_home()
            lines = ignore_path.read_text(encoding="utf-8").splitlines()
        assert "*" in lines
        assert "/workbench/" not in lines
        assert "!.gitignore" not in lines


def test_repository_runtime_gitignore_matches_generated_rules():
    repository_root = Path(__file__).resolve().parents[2]
    ignore_path = repository_root / ".improve-toolkit" / ".gitignore"
    assert tuple(ignore_path.read_text(encoding="utf-8").splitlines()) == (
        RUNTIME_GITIGNORE_LOCAL
    )


def test_prepare_data_home_config_track_memories_true():
    with tempfile.TemporaryDirectory(prefix="rp_cfg_true_") as workdir:
        data_home = Path(workdir) / ".improve-toolkit"
        data_home.mkdir()
        (data_home / "config.json").write_text('{"track_memories": true}', encoding="utf-8")
        env = {"IMPROVE_PROJECT_DIR": workdir}
        with patch.dict(os.environ, env, clear=True):
            assert prepare_data_home() == data_home
            lines = (data_home / ".gitignore").read_text(encoding="utf-8").splitlines()

        assert "*" not in lines
        assert "/workbench/" in lines
        for line in RUNTIME_GITIGNORE_TRACKED:
            assert line in lines


def test_prepare_data_home_config_default_false():
    with tempfile.TemporaryDirectory(prefix="rp_cfg_false_") as workdir:
        data_home = Path(workdir) / ".improve-toolkit"
        data_home.mkdir()
        env = {"IMPROVE_PROJECT_DIR": workdir}
        with patch.dict(os.environ, env, clear=True):
            # no config
            prepare_data_home()
            assert "*" in (data_home / ".gitignore").read_text(encoding="utf-8").splitlines()

            # explicit false
            (data_home / "config.json").write_text('{"track_memories": false}', encoding="utf-8")
            prepare_data_home()
            assert "*" in (data_home / ".gitignore").read_text(encoding="utf-8").splitlines()

            # missing key
            (data_home / "config.json").write_text('{"other": true}', encoding="utf-8")
            prepare_data_home()
            assert "*" in (data_home / ".gitignore").read_text(encoding="utf-8").splitlines()


def test_prepare_data_home_config_malformed_ignored():
    with tempfile.TemporaryDirectory(prefix="rp_cfg_bad_") as workdir:
        data_home = Path(workdir) / ".improve-toolkit"
        data_home.mkdir()
        (data_home / "config.json").write_text("{not valid json", encoding="utf-8")
        env = {"IMPROVE_PROJECT_DIR": workdir}
        with patch.dict(os.environ, env, clear=True):
            prepare_data_home()
            assert "*" in (data_home / ".gitignore").read_text(encoding="utf-8").splitlines()


def test_prepare_data_home_env_overrides_config():
    with tempfile.TemporaryDirectory(prefix="rp_cfg_env_") as workdir:
        data_home = Path(workdir) / ".improve-toolkit"
        data_home.mkdir()
        (data_home / "config.json").write_text('{"track_memories": true}', encoding="utf-8")

        # falsy env forces local even when config is true
        with patch.dict(
            os.environ,
            {"IMPROVE_PROJECT_DIR": workdir, "IMPROVE_TRACK_MEMORIES": "0"},
            clear=True,
        ):
            prepare_data_home()
            assert "*" in (data_home / ".gitignore").read_text(encoding="utf-8").splitlines()

        # truthy env forces tracked even when config is false
        (data_home / "config.json").write_text('{"track_memories": false}', encoding="utf-8")
        with patch.dict(
            os.environ,
            {"IMPROVE_PROJECT_DIR": workdir, "IMPROVE_TRACK_MEMORIES": "1"},
            clear=True,
        ):
            prepare_data_home()
            assert "*" not in (data_home / ".gitignore").read_text(encoding="utf-8").splitlines()


def test_prepare_data_home_config_switch_back():
    with tempfile.TemporaryDirectory(prefix="rp_cfg_switch_") as workdir:
        data_home = Path(workdir) / ".improve-toolkit"
        ignore_path = data_home / ".gitignore"
        config_path = data_home / "config.json"
        env = {"IMPROVE_PROJECT_DIR": workdir}
        with patch.dict(os.environ, env, clear=True):
            prepare_data_home()
            assert "*" in ignore_path.read_text(encoding="utf-8").splitlines()

            config_path.write_text('{"track_memories": true}', encoding="utf-8")
            prepare_data_home()
            assert "*" not in ignore_path.read_text(encoding="utf-8").splitlines()

            config_path.write_text('{"track_memories": false}', encoding="utf-8")
            prepare_data_home()
            lines = ignore_path.read_text(encoding="utf-8").splitlines()
            assert "*" in lines
            assert "!.gitignore" not in lines


def test_prepare_data_home_creates_default_config():
    with tempfile.TemporaryDirectory(prefix="rp_cfg_default_") as workdir:
        env = {"IMPROVE_PROJECT_DIR": workdir}
        with patch.dict(os.environ, env, clear=True):
            data_home = prepare_data_home()
            config_path = data_home / "config.json"
            assert config_path.is_file()
            assert json.loads(config_path.read_text(encoding="utf-8")) == {
                "track_memories": False
            }
            assert "*" in (data_home / ".gitignore").read_text(encoding="utf-8").splitlines()


def test_global_paths_ignore_project_overrides():
    home = Path.home()
    env = {
        "IMPROVE_PROJECT_DIR": "/project",
        "CLAUDE_PROJECT_DIR": "/claude-project",
        "IMPROVE_DATA_DIR": "/project-data",
        "IMPROVE_MEMORY_DIR": "/project-memory",
        "CODEX_HOME": "/codex-home",
    }
    with patch.dict(os.environ, env, clear=True):
        assert get_global_data_home() == home / ".improve-toolkit" / "global"
        assert get_global_memories_dir() == home / ".improve-toolkit" / "global" / "memories"
        assert get_data_home() == Path("/project-data")
        assert get_memories_dir() == Path("/project-memory")
        assert not get_global_data_home().exists()


def test_global_memory_override_expands_home_without_changing_global_state():
    with patch.dict(os.environ, {"HOME": str(Path.home()), "IMPROVE_GLOBAL_MEMORY_DIR": "~/custom-memory"}):
        assert get_global_memories_dir() == Path.home() / "custom-memory"
        assert get_global_data_home() == Path.home() / ".improve-toolkit" / "global"


def test_prepare_global_memory_stays_local_and_preserves_contents():
    for override in (False, True):
        for tracked in ("", "1"):
            with tempfile.TemporaryDirectory(prefix="rp_global_") as workdir:
                project = Path(workdir)
                env = {
                    "IMPROVE_PROJECT_DIR": workdir,
                    "IMPROVE_TRACK_MEMORIES": tracked,
                    "IMPROVE_GLOBAL_MEMORY_DIR": str(project / "custom-memory") if override else "",
                }
                with patch.dict(os.environ, env, clear=True):
                    project_data = get_data_home()
                    project_data.mkdir()
                    (project_data / "config.json").write_text('{"track_memories": true}')
                    memory_dir = get_global_memories_dir()
                    memory_dir.mkdir(parents=True, exist_ok=True)
                    (memory_dir / "MEMORY.md").write_text("Existing global fact")
                    (memory_dir / ".gitignore").write_text("!MEMORY.md\n/custom/\n")
                    assert prepare_global_memories_dir() == memory_dir
                    original = (memory_dir / ".gitignore").read_bytes()
                    prepare_global_memories_dir()
                    assert (memory_dir / ".gitignore").read_bytes() == original
                    assert (memory_dir / "MEMORY.md").read_text() == "Existing global fact"
                    assert (memory_dir / ".gitignore").read_text().splitlines()[-1] == "*"
                    assert "/custom/" in (memory_dir / ".gitignore").read_text()
                    assert "*" in (get_global_data_home() / ".gitignore").read_text().splitlines()
                    assert not (get_global_data_home() / "config.json").exists()
                    assert not (project_data / ".gitignore").exists()


def test_home_project_keeps_its_memory_and_tracking_rules():
    home = Path.home()
    with patch.dict(os.environ, {"IMPROVE_PROJECT_DIR": str(home), "IMPROVE_TRACK_MEMORIES": "1"}, clear=True):
        project_data = prepare_data_home()
        project_memory = get_memories_dir()
        project_memory.mkdir()
        source = project_memory / "MEMORY.md"
        source.write_text("Existing home project fact", encoding="utf-8")
        ignore_before = (project_data / ".gitignore").read_bytes()
        global_memory = prepare_global_memories_dir()
        assert global_memory != project_memory
        assert not (global_memory / "MEMORY.md").exists()
        assert source.read_text(encoding="utf-8") == "Existing home project fact"
        assert (project_data / ".gitignore").read_bytes() == ignore_before
        assert not (project_memory / ".gitignore").exists()


def test_scope_aliases_fail_before_preparing_files():
    home = Path.home()
    project = home / "project"
    shared = home / "shared"
    shared.mkdir()
    source = shared / "MEMORY.md"
    source.write_text("Keep original memory", encoding="utf-8")
    configurations = [
        {"IMPROVE_MEMORY_DIR": str(shared), "IMPROVE_GLOBAL_MEMORY_DIR": str(shared)},
        {"IMPROVE_DATA_DIR": str(shared), "IMPROVE_GLOBAL_MEMORY_DIR": str(shared / "memories")},
        {"IMPROVE_DATA_DIR": str(get_global_data_home())},
        {"IMPROVE_MEMORY_DIR": str(get_global_data_home() / "project-memories"), "IMPROVE_TRACK_MEMORIES": "1"},
        {"IMPROVE_MEMORY_DIR": str(shared), "IMPROVE_GLOBAL_MEMORY_DIR": str(shared / "nested")},
    ]
    alias = home / "alias"
    try:
        alias.symlink_to(shared, target_is_directory=True)
    except (OSError, NotImplementedError):
        pass  # Creating symlinks requires extra privileges on some Windows hosts.
    else:
        configurations.append({"IMPROVE_MEMORY_DIR": str(shared), "IMPROVE_GLOBAL_MEMORY_DIR": str(alias)})
    for overrides in configurations:
        with patch.dict(os.environ, {"IMPROVE_PROJECT_DIR": str(project), **overrides}, clear=True):
            for prepare in (prepare_data_home, prepare_global_memories_dir):
                try:
                    prepare()
                except ValueError:
                    pass
                else:
                    raise AssertionError(f"Accepted overlapping scope paths: {overrides}")
        assert source.read_text(encoding="utf-8") == "Keep original memory"
        assert not (shared / ".gitignore").exists()
        assert not (shared / "config.json").exists()
        assert not project.exists()
        assert not get_global_data_home().exists()


def test_global_override_cannot_adopt_home_project_store():
    home = Path.home()
    old_memory = home / ".improve-toolkit" / "memories"
    old_memory.mkdir(parents=True)
    (old_memory / "MEMORY.md").write_text("Home project only", encoding="utf-8")
    with patch.dict(os.environ, {
        "IMPROVE_PROJECT_DIR": str(home / "another-project"),
        "IMPROVE_GLOBAL_MEMORY_DIR": str(old_memory),
    }, clear=True):
        try:
            prepare_global_memories_dir()
        except ValueError:
            pass
        else:
            raise AssertionError("Global scope adopted the home project's store")
        assert not (old_memory / ".gitignore").exists()
        assert not get_global_data_home().exists()


def test_case_aliases_and_missing_children_are_isolated():
    home = Path.home()
    shared = home / "SharedMemory"
    shared.mkdir()
    alias = home / "sharedmemory"
    if not alias.exists():
        # A case-sensitive filesystem must continue to allow distinct names.
        alias.mkdir()
        with patch.dict(os.environ, {
            "IMPROVE_PROJECT_DIR": str(home / "project"),
            "IMPROVE_MEMORY_DIR": str(shared), "IMPROVE_GLOBAL_MEMORY_DIR": str(alias),
        }, clear=True):
            prepare_data_home()
            prepare_global_memories_dir()
        return
    assert shared.samefile(alias)
    global_data = get_global_data_home()
    global_data.mkdir(parents=True)
    configurations = [
        (shared, alias),
        (shared / "NewStore", alias / "newstore"),
        (shared, alias / "not-created"),
        (shared / "not-created", alias),
    ]
    for local, global_path in configurations:
        with patch.dict(os.environ, {
            "IMPROVE_PROJECT_DIR": str(home / "project"),
            "IMPROVE_MEMORY_DIR": str(local), "IMPROVE_GLOBAL_MEMORY_DIR": str(global_path),
        }, clear=True):
            for prepare in (prepare_data_home, prepare_global_memories_dir):
                try:
                    prepare()
                except ValueError:
                    pass
                else:
                    raise AssertionError("Accepted filesystem aliases")
    with patch.dict(os.environ, {
        "IMPROVE_PROJECT_DIR": str(home / "project"),
        "IMPROVE_DATA_DIR": str(global_data.with_name("GLOBAL")),
        "IMPROVE_TRACK_MEMORIES": "1",
    }, clear=True):
        for prepare in (prepare_data_home, prepare_global_memories_dir):
            try:
                prepare()
            except ValueError:
                pass
            else:
                raise AssertionError("Accepted aliased global runtime directory")
    assert not (shared / ".gitignore").exists()
    assert not (shared / "NewStore").exists()
    assert not (global_data / ".gitignore").exists()
    assert not (home / "project").exists()


def test_new_unicode_alias_is_rechecked_before_global_files_are_written():
    home = Path.home()
    # Detect the actual filesystem's normalization behavior with a test-only probe.
    probe = home / "Café-probe"
    probe.mkdir()
    if not (home / "Café-probe").exists():
        return
    local = home / "Café"
    global_path = home / "Café"
    with patch.dict(os.environ, {
        "IMPROVE_PROJECT_DIR": str(home / "project"),
        "IMPROVE_MEMORY_DIR": str(local), "IMPROVE_GLOBAL_MEMORY_DIR": str(global_path),
    }, clear=True):
        try:
            prepare_global_memories_dir()
        except ValueError:
            pass
        else:
            raise AssertionError("Accepted normalization aliases")
        assert not (local / ".gitignore").exists()
        assert not (get_global_data_home() / ".gitignore").exists()
        assert not list(local.iterdir())


def test_unresolvable_peer_paths_do_not_block_preparation():
    home = Path.home()
    loop = home / "loop"
    try:
        loop.symlink_to(loop, target_is_directory=True)
    except (OSError, NotImplementedError):
        return
    for failed_scope in ("project", "global"):
        override = "IMPROVE_MEMORY_DIR" if failed_scope == "project" else "IMPROVE_GLOBAL_MEMORY_DIR"
        with patch.dict(os.environ, {
            "IMPROVE_PROJECT_DIR": str(home / "project"), override: str(loop),
        }, clear=True):
            healthy = prepare_global_memories_dir if failed_scope == "project" else prepare_data_home
            broken = prepare_data_home if failed_scope == "project" else prepare_global_memories_dir
            assert healthy().is_dir()
            try:
                broken()
            except ValueError:
                pass
            else:
                raise AssertionError("Accepted an unresolvable active path")


# Wrap the functions themselves so both direct execution and external runners
# isolate home, including tests that clear all environment variables internally.
for _name, _test in list(globals().items()):
    if _name.startswith("test_") and callable(_test):
        globals()[_name] = isolated_global_home(_test)


ALL_TESTS = [
    test_case_aliases_and_missing_children_are_isolated,
    test_new_unicode_alias_is_rechecked_before_global_files_are_written,
    test_unresolvable_peer_paths_do_not_block_preparation,
    test_home_project_keeps_its_memory_and_tracking_rules,
    test_scope_aliases_fail_before_preparing_files,
    test_global_override_cannot_adopt_home_project_store,
    test_global_paths_ignore_project_overrides,
    test_global_memory_override_expands_home_without_changing_global_state,
    test_prepare_global_memory_stays_local_and_preserves_contents,
    test_claude_defaults,
    test_codex_defaults,
    test_dsh_defaults,
    test_pi_overrides_inherited_host_environment,
    test_antigravity_defaults,
    test_codex_plugin_root_detection,
    test_path_overrides,
    test_memory_override,
    test_prepare_data_home_creates_local_gitignore,
    test_prepare_data_home_track_memories_override,
    test_prepare_data_home_switches_between_modes,
    test_repository_runtime_gitignore_matches_generated_rules,
    test_prepare_data_home_config_track_memories_true,
    test_prepare_data_home_config_default_false,
    test_prepare_data_home_config_malformed_ignored,
    test_prepare_data_home_env_overrides_config,
    test_prepare_data_home_config_switch_back,
    test_prepare_data_home_creates_default_config,
]


def main():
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
        sys.exit(1)


if __name__ == "__main__":
    main()
