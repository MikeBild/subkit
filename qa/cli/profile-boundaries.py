"""Exercise two operator goals against a verified release CLI. Requires pexpect."""
import argparse
import contextlib
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pexpect

DELETE = "cli-retire-saved-engine-profile"
ROUTE = "cli-route-one-read-to-another-engine"
EXPECTED = {
    DELETE: "After confirming removal, only the selected saved engine disappears and the active connection survives reopening.",
    ROUTE: "A single health read reaches the explicitly selected engine. The next unqualified read reaches the original active engine.",
}

def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

@contextlib.contextmanager
def endpoint(label, events):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            events.append({"at": now(), "engine": label, "path": self.path.split("?")[0]})
            body = json.dumps({"status": "ok", "version": "12.1.6", "qa_endpoint": label}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()

def trial(binary, goal, attempt):
    trace, events = [], []
    result = {"goal_id": goal, "attempt": attempt, "started": now(), "expected": EXPECTED[goal],
              "trace": trace, "fixture_receipts": events}
    try:
        with tempfile.TemporaryDirectory() as home, endpoint("primary", events) as a, endpoint("secondary", events) as b:
            env = {"HOME": home, "PATH": os.defpath, "NO_COLOR": "1", "TERM": "xterm", "NO_UPDATE_CHECK": "1",
                   "NO_PROXY": "127.0.0.1,localhost"}
            cfg = Path(home, ".subkit")
            cfg.mkdir(mode=0o700)
            (cfg / "settings.json").write_text('{"updateCheck":false}')
            profiles = {name: {"engine_url": url, "api_key": "", "active_tenant_id": None}
                        for name, url in (("primary", a), ("secondary", b))}
            (cfg / "config.json").write_text(json.dumps({"active_profile": "primary", "profiles": profiles}))

            def run(*args):
                offset = len(events)
                p = subprocess.run([binary, *args], env=env, capture_output=True, text=True, timeout=20)
                entry = {"at": now(), "argv": list(args), "exit": p.returncode, "stdout": p.stdout,
                         "stderr": p.stderr, "received_by": sorted({x["engine"] for x in events[offset:]})}
                trace.append(entry)
                return entry

            def health(profile=None):
                return run("health", "--json", *(["--profile", profile] if profile else []))

            def healthy(entry, name):
                try:
                    return entry["exit"] == 0 and entry["received_by"] == [name] and json.loads(entry["stdout"])["health"]["status"] == "ok"
                except (ValueError, KeyError, TypeError):
                    return False

            if goal == DELETE:
                before = run("profile", "list")
                if before["exit"] or any(x not in before["stdout"] for x in profiles):
                    raise RuntimeError("fixture profiles unavailable")
                child = pexpect.spawn(str(binary), ["profile", "delete", "secondary"], env=env, encoding="utf-8", timeout=15)
                try:
                    child.expect('Delete profile "secondary"')
                    first = child.before + child.after
                    child.send("y")
                    child.expect(pexpect.EOF)
                    output = first + child.before
                finally:
                    child.close(force=True)
                trace.append({"at": now(), "argv": ["profile", "delete", "secondary"], "input": "y",
                              "exit": child.exitstatus, "stdout": re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", output)})
                after = run("profile", "list")
                selected = run("profile", "show")
                disk = json.loads((cfg / "config.json").read_text())
                result["readback"] = {"active_profile": disk["active_profile"], "stored_names": sorted(disk["profiles"])}
                ok = (child.exitstatus == 0 and after["exit"] == 0 and "secondary" not in after["stdout"] and
                      selected["exit"] == 0 and "primary (active)" in selected["stdout"] and a in selected["stdout"] and
                      sorted(disk["profiles"]) == ["primary"] and disk["active_profile"] == "primary")
            else:
                if not healthy(health(), "primary"):
                    raise RuntimeError("default route fixture control failed")
                one = health("secondary")
                after = health()
                ok = healthy(one, "secondary") and healthy(after, "primary")
            result["status"] = "passed" if ok else "failed"
    except (OSError, subprocess.TimeoutExpired, pexpect.ExceptionPexpect, RuntimeError, ValueError, KeyError) as exc:
        result.update(status="inconclusive", blocker=type(exc).__name__ + ": " + str(exc).split("\n")[0][:240])
    result["finished"] = now()
    return result

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("binary", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--goal", choices=sorted(EXPECTED), action="append")
    args = parser.parse_args()
    binary = args.binary.resolve()
    data = {"binary_sha256": hashlib.file_digest(binary.open("rb"), "sha256").hexdigest(), "trials": []}
    for goal in args.goal or EXPECTED:
        first = trial(binary, goal, 1)
        data["trials"].append(first)
        args.output.write_text(json.dumps(data, indent=2) + "\n")
        if first["status"] == "failed":
            data["trials"].append(trial(binary, goal, 2))
            args.output.write_text(json.dumps(data, indent=2) + "\n")
