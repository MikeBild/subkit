"""Verify a released CLI refreshes a local package only after its digest matches."""
import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import uuid
import zipfile
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def now():
    return datetime.now(timezone.utc).isoformat()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def archive(label):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as writer:
        writer.writestr("marker.txt", label)
    return stream.getvalue()


def inspect(path):
    data = path.read_bytes()
    with zipfile.ZipFile(io.BytesIO(data)) as reader:
        return dict(size=len(data), sha256=digest(data), marker=reader.read("marker.txt").decode())


def trial(binary):
    started = now()
    uid = uuid.uuid4().hex
    fid = "fid_" + uid
    previous, expected, other = [archive(k + uid) for k in ("old", "new", "alt")]
    calls, events = [], []
    healthy = False
    class Receiver(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, data, mime):
            events.append(dict(at=now(), method=self.command, path=self.path, http_status=200,
                               size=len(data), sha256=digest(data)))
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            if self.path != "/v1/packages/export":
                self.send_error(404)
                return
            self.rfile.read(int(self.headers["Content-Length"]))
            self.reply(json.dumps(dict(file_id=fid, sha256=digest(expected), size_bytes=len(expected),
                                       items_summary={"workflow": 1}, requires=[])).encode(), "application/json")

        def do_GET(self):
            if self.path != "/v1/packages/archives/" + fid:
                self.send_error(404)
                return
            self.reply(expected if healthy else other, "application/zip")

    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Receiver) as server:
        root = Path(tmp)
        dest = root / "workspace.zip"
        dest.write_bytes(previous)
        before = inspect(dest)
        cfg = root / ".subkit"
        cfg.mkdir()
        profile = dict(engine_url=f"http://127.0.0.1:{server.server_port}", api_key="synthetic", active_tenant_id=None)
        (cfg / "config.json").write_text(json.dumps(dict(active_profile="qa", profiles=dict(qa=profile))))
        (cfg / "settings.json").write_text('{"updateCheck":false}')
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        thread.start()
        try:
            for healthy in (False, True):
                argv = ["packages", "export", "--out", dest.name, "--json"]
                proc = subprocess.run([binary, *argv], cwd=tmp, capture_output=True, text=True, timeout=25,
                                      env=dict(HOME=tmp, PATH=os.defpath, NO_UPDATE_CHECK="1", NO_COLOR="1"))
                calls.append(dict(time=now(), argv=argv, exit=proc.returncode, stdout=proc.stdout, stderr=proc.stderr,
                                  disk=inspect(dest) if dest.exists() else None))
        finally:
            server.shutdown()
            thread.join()
    bad, good = calls
    valid = (len(events) == 4 and events[1]["sha256"] == digest(other) and events[3]["sha256"] == digest(expected)
             and good["exit"] == 0 and good["disk"] and good["disk"]["sha256"] == digest(expected))
    ok = bad["exit"] != 0 and "checksum" in (bad["stdout"] + bad["stderr"]).lower() and bad["disk"] == before
    return dict(started=started, finished=now(), status=("inconclusive" if not valid else "passed" if ok else "failed"),
                initial_disk=before, expected_sha256=digest(expected), served_mismatch_sha256=digest(other),
                calls=calls, http=events, fixture_cleanup=not root.exists() and not thread.is_alive())


if __name__ == "__main__":
    binary = str(Path(sys.argv[1]).resolve(strict=True))
    dest = Path(sys.argv[2])
    results = {"first": trial(binary)}
    dest.write_text(json.dumps(results, indent=2))
    if results["first"]["status"] == "failed":
        results["retest"] = trial(binary)
        dest.write_text(json.dumps(results, indent=2))
