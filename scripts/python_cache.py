"""Set Python's bytecode cache; execute with runpy to avoid caching this script."""

import os
import sys


def _configure_prefix() -> None:
    if sys.pycache_prefix is not None:
        return
    # Resolve the cache path without caching the bootstrap imports locally.
    original = sys.dont_write_bytecode
    sys.dont_write_bytecode = True
    try:
        from venv_cache import get_cache_root

        sys.pycache_prefix = str(get_cache_root() / "pycache")
    except (OSError, RuntimeError):
        # A broken cache override must not break the hooks. Keep the plugin
        # clean by disabling bytecode writes for this process and children.
        pass
    finally:
        if sys.pycache_prefix is not None:
            sys.dont_write_bytecode = original


_configure_prefix()

if sys.pycache_prefix is not None:
    # Venv setup changes cwd, so pass an absolute prefix to child interpreters.
    sys.pycache_prefix = os.path.abspath(sys.pycache_prefix)
    os.environ["PYTHONPYCACHEPREFIX"] = sys.pycache_prefix
if sys.dont_write_bytecode:
    os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
