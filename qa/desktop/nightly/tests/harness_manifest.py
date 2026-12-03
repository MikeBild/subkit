"""A committed harness with independently calculated producer digests, for ledger tests."""
import hashlib
from pathlib import Path
import subprocess
import tempfile
from unittest.mock import patch

import provenance


def committed_manifest(cleanup):
    tmp = tempfile.TemporaryDirectory()
    cleanup(tmp.cleanup)
    repo = Path(tmp.name)
    digests = {}
    for name in provenance.HARNESS_FILES:
        data = name.encode()
        target = repo / name
        target.parent.mkdir(exist_ok=True, parents=True)
        target.write_bytes(data)
        digests[name] = hashlib.sha256(data).hexdigest()

    def git(*args):
        return subprocess.check_output(["git", *args], cwd=repo, text=True).strip()

    git("init", "-q")
    git("add", ".")
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "Record fixture harness")
    directory = patch.object(provenance, "ROOT", repo)
    directory.start()
    cleanup(directory.stop)
    return {"qa_commit": git("rev-parse", "HEAD"), "files": digests}
