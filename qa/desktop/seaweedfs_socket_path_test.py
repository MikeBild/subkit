#!/usr/bin/env python3
"""bug #1578: the bundled Engine sign-in fixture could not start SeaweedFS on hosted macOS.

desktop-nightly runs the fixture under `<workspace>/.journeys/run/desktop-nightly/bundled-server-oidc`.
SeaweedFS 4.55 placed its gRPC Unix sockets below that root (`-grpc.localSocketDir=$root/s3/sockets`),
so a socket path such as `.../s3/sockets/seaweedfs-master-grpc-37535.sock` exceeded the Unix socket
path limit (104 bytes on macOS, 108 on Linux) and SeaweedFS exited 255 in the listener phase.
The startup diagnostic did not recognize 4.55's wording and recorded `unclassified`.
"""
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DIAGNOSTIC = ROOT / "qa/desktop/seaweedfs-startup-diagnostic.py"
# macOS sun_path holds 104 bytes including the terminating NUL.
MACOS_SOCKET_PATH_MAX = 103
# The longest socket name SeaweedFS 4.55 creates in -grpc.localSocketDir.
LONGEST_SOCKET_NAME = "seaweedfs-volume-grpc-65535.sock"
# Same depth as the hosted macOS runner: /Users/runner/work/subkit/subkit/.journeys/run/desktop-nightly
RUNNER_WORKSPACE = "Users/runner/work/subkit/subkit/.journeys/run/desktop-nightly"

FATAL_455 = (
    'F1218 13:05:11.123456 server.go:462 Check gRPC local socket folder '
    '(-grpc.localSocketDir="/Users/runner/work/subkit/subkit/.journeys/run/desktop-nightly/'
    'bundled-server-oidc/s3/sockets"): socket path "/Users/runner/work/subkit/subkit/.journeys/run/'
    'desktop-nightly/bundled-server-oidc/s3/sockets/seaweedfs-master-grpc-37535.sock" is 125 bytes '
    "and does not fit the platform's 103-byte Unix socket path limit; use a shorter -grpc.localSocketDir\n"
)

FAKE_WEED = """#!/usr/bin/env bash
# Records the socket folder SeaweedFS would use, then fails like an early exit.
for arg in "$@"; do
  case "$arg" in -grpc.localSocketDir=*) dir="${arg#-grpc.localSocketDir=}" ;; esac
done
python3 - "$dir" "$RECORD" <<'PY'
import json, os, stat, sys
path, record = sys.argv[1:]
info = {"dir": path, "exists": os.path.isdir(path)}
if info["exists"]:
    st = os.stat(path)
    info["mode"] = stat.S_IMODE(st.st_mode)
    info["owned"] = st.st_uid == os.getuid()
open(record, "w").write(json.dumps(info))
PY
exit 255
"""


class SocketPathDiagnosticTest(unittest.TestCase):
    def test_bug_1578_classifies_seaweedfs_455_socket_path_limit(self):
        with tempfile.TemporaryDirectory(prefix="qa-weed-diag-") as name:
            work = Path(name)
            (work / "evidence").mkdir()
            (work / "s3.log").write_text("I1218 startup\n" + FATAL_455)
            result = subprocess.run(
                ["python3", "-I", str(DIAGNOSTIC), str(work / "s3.log"), str(work / "evidence"), "255", "listener"],
                capture_output=True, text=True, check=True,
            )
            receipt_text = (work / "evidence/seaweedfs-startup-failure.json").read_text()
            receipt = json.loads(receipt_text)
            self.assertEqual(receipt["classification"], ["unix_socket_path"])
            self.assertEqual(receipt["phase"], "listener")
            self.assertEqual(receipt["child_exit"], 255)
            # Classification only: no log text leaves the private log.
            self.assertNotIn("/Users/runner", receipt_text + result.stderr)


class SocketFolderTest(unittest.TestCase):
    def test_bug_1578_deep_runtime_gets_short_private_socket_folder(self):
        with tempfile.TemporaryDirectory(prefix="qa-weed-sock-") as name:
            work = Path(name)
            runtime = work / RUNNER_WORKSPACE
            root = runtime / "bundled-server-oidc"
            for directory in ("config", "logs", "s3"):
                (root / directory).mkdir(parents=True)
            (runtime / "evidence").mkdir()
            weed = work / "weed"
            weed.write_text(FAKE_WEED)
            weed.chmod(0o700)
            record = work / "record.json"
            body = """
set -euo pipefail
root="$FIXTURE_ROOT"
s3="$FAKE_WEED"
s3_access=synthetic
s3_secret=synthetic
master_port=1 master_grpc_port=2 volume_port=3 volume_grpc_port=4
filer_port=5 filer_grpc_port=6 s3_port=7 s3_grpc_port=8
source qa/desktop/bundled-seaweedfs.sh
start_bundled_seaweedfs
"""
            env = dict(os.environ, QA_RUNTIME=str(runtime), FIXTURE_ROOT=str(root),
                       FAKE_WEED=str(weed), RECORD=str(record))
            result = subprocess.run(["bash", "-c", body], cwd=ROOT, env=env,
                                    capture_output=True, text=True, timeout=30)
            self.assertEqual(result.returncode, 1, result.stderr)
            seen = json.loads(record.read_text())
            socket = os.path.join(seen["dir"], LONGEST_SOCKET_NAME)
            self.assertLessEqual(len(socket.encode()), MACOS_SOCKET_PATH_MAX,
                                 f"socket path {socket!r} does not fit the macOS Unix socket path limit")
            self.assertTrue(seen["exists"], "the socket folder must exist before SeaweedFS starts")
            self.assertEqual(seen["mode"], 0o700, "the socket folder must be private to the job")
            self.assertTrue(seen["owned"])
            # The child exited, so its job-owned socket folder is removed again.
            self.assertFalse(os.path.exists(seen["dir"]), "the socket folder must not outlive the child")

    def test_bug_1578_socket_folder_is_unique_per_start(self):
        with tempfile.TemporaryDirectory(prefix="qa-weed-sock-") as name:
            work = Path(name)
            root = work / "bundled-server-oidc"
            for directory in ("config", "logs", "s3"):
                (root / directory).mkdir(parents=True)
            weed = work / "weed"
            weed.write_text(FAKE_WEED)
            weed.chmod(0o700)
            seen = []
            for attempt in range(2):
                record = work / f"record-{attempt}.json"
                body = """
set -euo pipefail
root="$FIXTURE_ROOT"
s3="$FAKE_WEED"
s3_access=synthetic s3_secret=synthetic
master_port=1 master_grpc_port=2 volume_port=3 volume_grpc_port=4
filer_port=5 filer_grpc_port=6 s3_port=7 s3_grpc_port=8
source qa/desktop/bundled-seaweedfs.sh
start_bundled_seaweedfs
"""
                env = dict(os.environ, FIXTURE_ROOT=str(root), FAKE_WEED=str(weed), RECORD=str(record))
                env.pop("QA_RUNTIME", None)
                subprocess.run(["bash", "-c", body], cwd=ROOT, env=env, capture_output=True, timeout=30)
                seen.append(json.loads(record.read_text())["dir"])
            self.assertNotEqual(seen[0], seen[1])


if __name__ == "__main__":
    unittest.main()
