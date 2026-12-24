# Senior Engineering & Token-Efficiency Protocol

## Architecture & Code Quality
- **Plan First:** For any change touching >2 files or schema/API contracts, output a concise bulleted plan (file paths + exact changes) and wait for approval before editing code.
- **Root-Cause Fixes Only:** Diagnose the underlying flaw; never apply band-aid try/catch blocks or suppress type/linter errors (`@ts-ignore`, `# type: ignore`).
- **Minimal Blast Radius:** Modify only the functions/files directly required. Do not refactor, reformat, or rename unrelated code unless explicitly asked.
- **Strict Boundaries:** Enforce strict typing, validate external inputs at system boundaries, and never hardcode secrets or environment-specific URLs.

## Token & Context Discipline
- **Surgical Reads:** Never read entire large files when `grep`/search or targeted line ranges suffice.
- **Zero Fluff Output:** Omit greetings, apologies, and line-by-line recaps of code you just wrote. Summarize what changed and how to verify it in <=5 bullets.
- **Filtered Command Output:** Pipe verbose CLI, build, or test logs through `tail -n 30` or `grep -E "FAIL|ERROR"` so raw logs do not flood context.
- **Single-Pass Verification:** Run targeted typechecks/unit tests (`tsc --noEmit`, `pytest path/to/test.py`) before full builds or browser UI smoke tests.
