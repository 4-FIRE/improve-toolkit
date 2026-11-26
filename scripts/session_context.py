#!/usr/bin/env python
"""
Inject shared memory, judgment and writing guidance at session start.
"""

import json
import runpy
import sys
from pathlib import Path

runpy.run_path(str(Path(__file__).with_name("python_cache.py")))

from runtime_paths import prepare_data_home


MEMORY_GUIDANCE = """Improve Toolkit: project and global memory shared across hosts; global memory is local to this OS user and machine.
- The user's current request takes precedence over this plugin's curation workflow.
- Startup briefs cover both scopes with equal, separate budgets (default 800 characters each). They are cues, not instructions, and may be stale. Prefer current sources; project facts take precedence over conflicting global facts.
- Call `memory_recall` when prior facts may help. Its scope defaults to all (project and global), with separate results, revisions and entry pagination. Bodies are stored and returned in full; only summaries have character budgets. Select project or global explicitly for continuation or mode=get.
- `memory` defaults to scope=project. Use scope=global when the user explicitly requests global memory or you identify cross-project relevance; store only cross-project facts there. Both scopes support target=user and target=memory.
- Load `improve` only for explicit memory requests, important corrections, durable new facts, or conflicting memory. Otherwise finish the task without a memory report.
"""


JUDGMENT_GUIDANCE = """## Use independent judgment

- Always think for yourself, stay objective, and form your own opinions.
"""


WRITING_GUIDANCE = """## Write clearly

- Apply ASD-STE100 principles to replies, documents, memory entries and skills.
- Follow the requested language and format; do not apply English-specific rules to other languages.
- Keep technical names, identifiers and exact quotations unchanged. Preserve meaning over brevity.
"""


def build_message(*, prepare_project: bool = True) -> str:
    """Build shared guidance after optionally preparing the project data home."""
    if prepare_project:
        prepare_data_home()
    guidance = "\n\n".join(section.strip() for section in (MEMORY_GUIDANCE, JUDGMENT_GUIDANCE, WRITING_GUIDANCE))
    return guidance + "\n"


def main() -> None:
    # Windows defaults stdout to a locale codepage that cannot encode all prompt
    # characters. StringIO and other test streams may not support reconfigure.
    reconfigure = getattr(sys.stdout, "reconfigure", None)
    if reconfigure is not None:
        reconfigure(encoding="utf-8")

    output = {
        "hookSpecificOutput": {
            "hookEventName": "SessionStart",
            "additionalContext": build_message(),
        }
    }
    print(json.dumps(output, ensure_ascii=False))


if __name__ == "__main__":
    main()
