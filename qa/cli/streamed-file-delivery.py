"""Exercise the released CLI against an isolated, disk-backed upload receiver.

Run: python qa/cli/streamed-file-delivery.py PATH_TO_SIGNED_CLI OUTPUT_JSON
Only the CLI is under test. No real provider, user credential or tenant is used.
"""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import threading
import uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MIME = "cli-deliver-export-with-declared-media-type"
FORCE = "cli-force-retransmission-of-known-content"


def now():
    return datetime.now(timezone.utc).isoformat()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def trial(binary, goal):
    events = []
    calls = []
    started = now()
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        incoming = root / "received"
        incoming.mkdir()
        received = []
        fid = "fid_" + str(uuid.uuid4())
        export = (json.dumps({"batch": uuid.uuid4().hex, "data": "x" * (6 * 1024**2)}) + "\n").encode()
        (root / "export.bin").write_bytes(export)
        expected_hash = digest(export)
        registration = {}
        lookup = "/v1/files/" + fid

        class Receiver(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def reply(self, status, payload, **fields):
                events.append(dict(at=now(), method=self.command, path=self.path, status=status, **fields))
                data = json.dumps(payload).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def read_body(self):
                return self.rfile.read(int(self.headers.get("Content-Length", "0")))

            def metadata(self):
                data = received[-1].read_bytes()
                return dict(id=fid, status="ready", filename="export.bin", content_type=registration["content_type"],
                            size_bytes=len(data), sha256=digest(data), scan_result=None, created_at=started,
                            updated_at=now(), deleted_at=None)

            def do_POST(self):
                body = json.loads(self.read_body())
                if self.path == "/v1/files/batch-create":
                    item = body["files"][0]
                    registration.update(item)
                    hit = bool(received and item.get("sha256") == digest(received[-1].read_bytes()))
                    entry = dict(id=fid, upload_url=lookup + "/upload", headers={}, expires_in=3600, dedup=hit)
                    self.reply(200, {"files": [entry]}, dedup=hit, registration=item)
                elif self.path == lookup + "/finalize" and received:
                    meta = self.metadata()
                    ok = meta["sha256"] == body.get("sha256")
                    self.reply(200 if ok else 400, meta if ok else {}, matched=ok)
                else:
                    self.reply(404, {})

            def do_PUT(self):
                if self.path != lookup + "/upload":
                    self.reply(404, {})
                    return
                data = self.read_body()
                dest = incoming / str(len(received) + 1)
                dest.write_bytes(data)
                received.append(dest)
                self.reply(200, {}, byte_count=len(data), sha256=digest(data), content_type=self.headers.get("Content-Type"))

            def do_GET(self):
                if self.path == lookup and received:
                    self.reply(200, self.metadata())
                else:
                    self.reply(404, {})

        with ThreadingHTTPServer(("127.0.0.1", 0), Receiver) as server:
            thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.025}, daemon=True)
            thread.start()
            try:
                cfg = root / ".subkit"
                cfg.mkdir()
                profile = dict(engine_url=f"http://127.0.0.1:{server.server_port}", api_key="synthetic", active_tenant_id=None)
                (cfg / "config.json").write_text(json.dumps(dict(active_profile="qa", profiles={"qa": profile})))
                (cfg / "settings.json").write_text('{"updateCheck":false}')

                def run(*flags):
                    args = ["files", "upload", "export.bin", *flags, "--json"]
                    begin = len(events)
                    proc = subprocess.run([binary, *args], cwd=root, timeout=45, text=True, capture_output=True,
                                          env=dict(HOME=temp, PATH=os.defpath, NO_COLOR="1", NO_UPDATE_CHECK="1"))
                    calls.append(dict(at=now(), args=args, exit=proc.returncode, stdout=proc.stdout, stderr=proc.stderr,
                                      receiver_events=list(range(begin, len(events)))))
                    return proc

                if goal == MIME:
                    first = run("--content-type", "application/json")
                    transfer = [e for e in events if e["method"] == "PUT"]
                    agreed = bool(transfer and registration.get("content_type") == transfer[-1]["content_type"] == "application/json")
                    status = "passed" if first.returncode == 0 and agreed and len(received) == 1 and received[0].read_bytes() == export else "failed"
                else:
                    first = run()
                    control = first.returncode == 0 and len(received) == 1 and received[0].read_bytes() == export
                    status = "inconclusive"
                    if control:
                        second = run("--no-dedup")
                        status = "passed" if second.returncode == 0 and len(received) == 2 and received[-1].read_bytes() == export else "failed"
                if any(e["status"] >= 400 for e in events) or not events:
                    status = "inconclusive"
                return dict(goal=goal, started=started, finished=now(), status=status, input_sha256=expected_hash,
                            size_bytes=len(export), calls=calls, receiver=events,
                            disk_readbacks=[dict(bytes=p.stat().st_size, sha256=digest(p.read_bytes())) for p in received])
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    binary = str(Path(sys.argv[1]).resolve(strict=True))
    output = Path(sys.argv[2])
    result = {}
    for goal_id in (MIME, FORCE):
        attempts = [trial(binary, goal_id)]
        result[goal_id] = attempts
        output.write_text(json.dumps(result, indent=2) + "\n")
        if attempts[0]["status"] == "failed":
            attempts.append(trial(binary, goal_id))
            output.write_text(json.dumps(result, indent=2) + "\n")
