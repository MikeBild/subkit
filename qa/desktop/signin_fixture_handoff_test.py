#!/usr/bin/env python3
"""bug #1581: the bundled Engine sign-in fixture provided no readback key and no Engine control, so the
signed-in QA-11 tray journeys always skipped.

The macOS fixture cannot run on Linux, so these tests exercise its two shell building blocks directly:

- qa/desktop/configure-runtime-oidc.sh hands the bootstrap workspace API key over in a 0600 file when
  QA_READBACK_KEY_FILE names one, and never writes the key to its output or the uploaded evidence;
- qa/desktop/fixture-engine-supervisor.sh supervises a (fake) Engine: the generated `engine-control`
  executable stops it and starts it again on the same origin with the same data, and an unexpected
  Engine exit still ends the fixture.
"""
import json
import os
import socket
import stat
import subprocess
import tempfile
import textwrap
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SECRET = "sk_fixture_readback_" + "0123456789abcdef" * 2


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def ready(origin: str) -> bool:
    try:
        return subprocess.run(["curl", "--noproxy", "*", "--fail", "--silent", "--max-time", "2", f"{origin}/ready"],
                              capture_output=True, timeout=5).returncode == 0
    except subprocess.TimeoutExpired:
        return False


def alive(pid: int) -> bool:
    """A process that still runs (a reparented zombie in a container without an init reaper is gone)."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    try:
        return "\tZ" not in Path(f"/proc/{pid}/status").read_text().split("State:", 1)[1].splitlines()[0]
    except (OSError, IndexError):
        return True


class SetupEngine(BaseHTTPRequestHandler):
    def do_POST(self):  # noqa: N802
        self.rfile.read(int(self.headers.get("content-length") or 0))
        body = json.dumps({"api_key": SECRET, "tenant_id": "tenant-1", "user_id": "user-1"}).encode()
        self.send_response(201)
        self.send_header("content-type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


FAKE_CLI = textwrap.dedent("""\
    #!/usr/bin/env bash
    if [[ "$1 $2" == "settings get" ]]; then
      echo '{"value":[{"id":"api-key","protocol":"api_key"},{"id":"qa-oidc","protocol":"oidc"}],"meta":{"source":"global"}}'
    fi
    """)


class ReadbackKeyHandoffTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.runtime = Path(tmp.name).resolve()
        self.root = self.runtime / "bundled-server-oidc"
        (self.root / "config").mkdir(parents=True)
        (self.runtime / "evidence").mkdir()
        self.cli = self.runtime / "subkit"
        self.cli.write_text(FAKE_CLI)
        self.cli.chmod(0o700)
        server = ThreadingHTTPServer(("127.0.0.1", 0), SetupEngine)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        self.origin = f"http://127.0.0.1:{server.server_address[1]}"

    def configure(self, **extra):
        env = {**os.environ, "QA_RUNTIME": str(self.runtime), "QA_FIXTURE_ROOT": str(self.root),
               "QA_CLI": str(self.cli), "QA_ENGINE_ORIGIN": self.origin, "QA_OIDC_ISSUER": "http://127.0.0.1:1",
               "QA_BOOTSTRAP_TOKEN": "bootstrap"}
        env.pop("QA_VAULT_NIGHTLY", None)
        env.update(extra)
        return subprocess.run(["bash", "qa/desktop/configure-runtime-oidc.sh"], cwd=ROOT, env=env,
                              capture_output=True, text=True, timeout=60)

    def test_bug_1581_the_bootstrap_workspace_key_is_handed_over_privately(self):
        target = self.root / "config" / "readback-key"
        done = self.configure(QA_READBACK_KEY_FILE=str(target))

        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(target.read_text(), SECRET)
        self.assertEqual(stat.S_IMODE(target.stat().st_mode), 0o600)
        self.assertNotIn(SECRET, done.stdout + done.stderr)
        for path in (self.runtime / "evidence").rglob("*"):
            self.assertNotIn(SECRET, path.read_text(errors="replace"), path)

    def test_bug_1823_the_vault_journeys_get_a_private_setup_file(self):
        done = self.configure(QA_VAULT_NIGHTLY="1")

        self.assertEqual(done.returncode, 0, done.stderr)
        setup = self.root / "config" / "vault-setup.json"
        self.assertEqual(set(json.loads(setup.read_text())), {"api_key", "user_id", "tenant_id"})
        self.assertEqual(stat.S_IMODE(setup.stat().st_mode), 0o600)
        self.assertNotIn(SECRET, done.stdout + done.stderr)

    def test_without_a_target_no_key_file_is_written(self):
        done = self.configure()

        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(sorted(p.name for p in (self.root / "config").iterdir()), [])
        self.assertNotIn(SECRET, done.stdout + done.stderr)

    def test_a_key_file_outside_the_fixture_root_is_refused(self):
        done = self.configure(QA_READBACK_KEY_FILE=str(self.runtime / "readback-key"))

        self.assertNotEqual(done.returncode, 0)
        self.assertFalse((self.runtime / "readback-key").exists())


FAKE_ENGINE = textwrap.dedent("""\
    import os, sys
    from http.server import BaseHTTPRequestHandler, HTTPServer
    port, data = int(sys.argv[1]), sys.argv[2]
    with open(os.path.join(data, "starts"), "a") as f:
        f.write(f"{os.getpid()}\\n")
    if os.path.exists(os.path.join(data, "crash")):
        sys.exit(3)
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200 if self.path == "/ready" else 404); self.end_headers()
            self.wfile.write(open(os.path.join(data, "record")).read().encode())
        def log_message(self, *a):
            print("request.completed", self.path, flush=True)
    HTTPServer(("127.0.0.1", port), H).serve_forever()
    """)

SUPERVISED = textwrap.dedent("""\
    set -euo pipefail
    root="$FIXTURE_ROOT"; engine_origin="$ENGINE_ORIGIN"
    source qa/desktop/fixture-engine-supervisor.sh
    launch_engine() {
      python3 "$FAKE_ENGINE" "$ENGINE_PORT" "$root/data" >>"$root/logs/engine.log" 2>&1 &
      engine_pid=$!
    }
    cleanup() { status=$?; [[ -n "${engine_pid:-}" ]] && kill "$engine_pid" 2>/dev/null; echo "$status" > "$root/exited"; }
    trap cleanup EXIT
    trap 'exit 143' TERM
    launch_engine
    wait_engine_ready 30
    write_engine_control "$root/engine-control"
    echo ready > "$root/ready"
    supervise_engine
    """)


class EngineControlTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve() / "bundled-server-oidc"
        for sub in ("data", "logs"):
            (self.root / sub).mkdir(parents=True)
        (self.root / "data" / "record").write_text("same data")
        (Path(tmp.name) / "engine.py").write_text(FAKE_ENGINE)
        (Path(tmp.name) / "fixture.sh").write_text(SUPERVISED)
        self.port = free_port()
        self.origin = f"http://127.0.0.1:{self.port}"
        self.env = {**os.environ, "FIXTURE_ROOT": str(self.root), "ENGINE_ORIGIN": self.origin,
                    "ENGINE_PORT": str(self.port), "FAKE_ENGINE": str(Path(tmp.name) / "engine.py")}
        self.fixture = subprocess.Popen(["bash", str(Path(tmp.name) / "fixture.sh")], cwd=ROOT, env=self.env,
                                        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True,
                                        start_new_session=True)
        self.addCleanup(self.stop_fixture)
        deadline = time.monotonic() + 30
        while not (self.root / "ready").exists():
            if self.fixture.poll() is not None or time.monotonic() > deadline:
                self.fail(f"fake fixture did not become ready: {self.fixture.stderr.read()}")
            time.sleep(0.1)
        self.control = self.root / "engine-control"

    def stop_fixture(self):
        if self.fixture.poll() is None:
            self.fixture.terminate()
            self.fixture.wait(timeout=20)
        self.fixture.stderr.close()

    def act(self, action: str) -> subprocess.CompletedProcess:
        return subprocess.run([str(self.control), action], capture_output=True, text=True, timeout=90,
                              env={**os.environ, "QA_ENGINE_CONTROL_SECONDS": "30"})

    def starts(self) -> list[str]:
        return (self.root / "data" / "starts").read_text().split()

    def test_bug_1581_engine_control_stops_and_restarts_the_engine_on_the_same_origin_and_data(self):
        self.assertTrue(os.access(self.control, os.X_OK))
        self.assertTrue(ready(self.origin))

        stopped = self.act("stop")
        self.assertEqual(stopped.returncode, 0, stopped.stderr)
        self.assertFalse(ready(self.origin))
        self.assertIsNone(self.fixture.poll(), "stopping the Engine must not end the fixture")
        self.assertEqual(self.act("stop").returncode, 0, "stop is idempotent")

        started = self.act("start")
        self.assertEqual(started.returncode, 0, started.stderr)
        self.assertTrue(ready(self.origin))
        answer = subprocess.run(["curl", "--noproxy", "*", "--silent", f"{self.origin}/ready"],
                                capture_output=True, text=True, timeout=10).stdout
        self.assertEqual(answer, "same data")
        self.assertEqual(len(self.starts()), 2)
        self.assertEqual(self.act("start").returncode, 0, "start is idempotent")
        self.assertEqual(len(self.starts()), 2)
        # The Engine log keeps growing, so log offsets taken before the outage stay valid.
        self.assertGreaterEqual((self.root / "logs" / "engine.log").read_text().count("request.completed"), 2)

        self.fixture.terminate()
        self.fixture.wait(timeout=20)
        restarted = int(self.starts()[-1])
        time.sleep(0.5)
        self.assertFalse(alive(restarted), "the fixture's cleanup stops the restarted Engine, not only the first one")

    def test_an_unknown_action_is_refused(self):
        refused = self.act("restart")

        self.assertEqual(refused.returncode, 2)
        self.assertIn("stop|start", refused.stderr)
        self.assertTrue(ready(self.origin))

    def test_an_engine_that_cannot_start_again_reports_failure(self):
        self.assertEqual(self.act("stop").returncode, 0)
        (self.root / "data" / "crash").write_text("x")
        failed = self.act("start")

        self.assertNotEqual(failed.returncode, 0)
        self.assertIsNone(self.fixture.poll(), "a failed restart leaves the fixture running for cleanup")
        (self.root / "data" / "crash").unlink()

    def test_an_unexpected_engine_exit_still_ends_the_fixture(self):
        engine = int(self.starts()[-1])
        os.kill(engine, 9)

        self.fixture.wait(timeout=20)
        self.assertNotEqual(self.fixture.returncode, 0)

    def test_control_after_the_fixture_ended_fails(self):
        self.stop_fixture()

        self.assertEqual(self.act("stop").returncode, 1)


if __name__ == "__main__":
    unittest.main()
