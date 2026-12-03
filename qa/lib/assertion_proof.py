"""Link an assertion in a committed launcher to the run's recorded QA revision."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def assertion_proof(source, prefix, output):
    commit = (output / "qa-commit.txt").read_text().strip()
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Missing full QA commit for assertion proof")
    matches = [(i, line.strip()) for i, line in enumerate(source.read_text().splitlines(), 1)
               if line.strip().startswith(prefix)]
    if len(matches) != 1:
        raise ValueError(f"Expected one assertion starting with {prefix!r} in {source.name}")
    line, excerpt = matches[0]
    path = source.relative_to(ROOT).as_posix()
    return {"path": path, "line": line, "excerpt": excerpt,
            "url": f"https://github.com/MikeBild/subkit-qa/blob/{commit}/{path}#L{line}"}
