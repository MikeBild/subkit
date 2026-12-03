"""Exercise interrupted refresh of an existing local export using the signed CLI.

Usage: python qa/cli/interrupted-download.py SIGNED_CLI evidence.json
"""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def now():
    return datetime.now(timezone.utc).isoformat()


def fingerprint(data):
    return {"size": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def trial(binary):
    started = now()
    key = uuid.uuid4().hex
    fid = "fid_" + key
    path = "/v1/files/" + fid
    old = ("previous approved export " + key).encode()
    new = (key.encode() + b"\n") * 65536
    events = []
    cut = 65536
    interrupted = True

    class Receiver(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path == path:
                body = json.dumps(dict(id=fid, status="ready", filename="export.txt", content_type="text/plain",
                                       size_bytes=len(new), sha256=fingerprint(new)["sha256"], scan_result=None,
                                       created_at=started, updated_at=started, deleted_at=None)).encode()
                mime = "application/json"
            elif self.path == path + "/content":
                body = new
                mime = "text/plain"
            else:
                self.send_error(404)
                return
            partial = self.path.endswith("/content") and interrupted
            sent = body[:cut] if partial else body
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Content-Type", mime)
            self.end_headers()
            self.wfile.write(sent)
            self.wfile.flush()
            events.append(dict(at=now(), path=self.path, status=200, advertised=len(body), sent=len(sent)))
            if partial:
                time.sleep(0.15)
            self.close_connection = True

    result = dict(started=started, file_id=fid, previous=fingerprint(old), replacement=fingerprint(new),
                  requests=events, calls=[])
    with tempfile.TemporaryDirectory() as temp, ThreadingHTTPServer(("127.0.0.1", 0), Receiver) as server:
        root = Path(temp)
        cfg = root / ".subkit"
        cfg.mkdir()
        profile = dict(engine_url=f"http://127.0.0.1:{server.server_port}", api_key="synthetic", active_tenant_id=None)
        (cfg / "config.json").write_text(json.dumps(dict(active_profile="qa", profiles=dict(qa=profile))))
        (cfg / "settings.json").write_text('{"updateCheck":false}')
        dest = root / "approved.txt"
        dest.write_bytes(old)
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        thread.start()
        try:
            for label in ("interrupted", "healthy_retry"):
                interrupted = label == "interrupted"
                args = ["files", "download", fid, "--output", dest.name]
                start = len(events)
                proc = subprocess.run([binary, *args], cwd=temp, capture_output=True, text=True, timeout=25,
                                      env=dict(HOME=temp, PATH=os.defpath, NO_UPDATE_CHECK="1", NO_COLOR="1"))
                result["calls"].append(dict(label=label, at=now(), args=args, exit=proc.returncode,
                                            stdout=proc.stdout[:1200], stderr=proc.stderr[:1200].replace(temp, "<fixture>"),
                                            readback=fingerprint(dest.read_bytes()) if dest.exists() else None,
                                            requests=list(range(start, len(events)))))
            first, retry = result["calls"]
            valid = (any(e["path"] == path + "/content" and e["sent"] == cut for e in events)
                     and retry["exit"] == 0 and retry["readback"] == result["replacement"])
            result["status"] = "inconclusive" if not valid else (
                "passed" if first["exit"] != 0 and first["readback"] == result["previous"] else "failed")
        except (OSError, subprocess.TimeoutExpired) as exc:
            result.update(status="inconclusive", blocker=type(exc).__name__)
        finally:
            server.shutdown()
            thread.join()
    result["finished"] = now()
    return result


if __name__ == "__main__":
    binary = str(Path(sys.argv[1]).resolve(strict=True))
    dest = Path(sys.argv[2])
    results = {"first": trial(binary)}
    dest.write_text(json.dumps(results, indent=2) + "\n")
    if results["first"]["status"] == "failed":
        results["retest"] = trial(binary)
        dest.write_text(json.dumps(results, indent=2) + "\n")
