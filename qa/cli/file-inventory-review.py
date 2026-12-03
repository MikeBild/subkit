"""Run the published SubKit CLI against a separate, synthetic file inventory."""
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
from urllib.parse import parse_qsl, urlsplit

PAGE = "cli-continue-file-inventory-from-saved-cursor"
TRIAGE = "cli-identify-failed-attachments-for-one-conversation"


def now():
    return datetime.now(timezone.utc).isoformat()


def trial(binary, goal):
    events, calls = [], []
    stamp = now()
    owners = ["conversation:" + str(uuid.uuid4()) for _ in range(2)]
    rows = []
    for i, (status, owner) in enumerate(zip(["ready", "failed", "failed", "ready"], [0, 0, 1, 1])):
        rows.append(dict(id="fid_" + str(uuid.uuid4()), filename=f"export-{i}.txt", status=status,
                         linked_to=owners[owner], content_type="text/plain", sha256=None, size_bytes=42,
                         scan_result=None, created_at=stamp, updated_at=stamp, deleted_at=None))
    cursor = "after:" + uuid.uuid4().hex
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        ledger = root / "ledger.json"
        ledger.write_text(json.dumps(rows))

        class Fixture(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_GET(self):
                parsed = urlsplit(self.path)
                query = dict(parse_qsl(parsed.query))
                status = 200 if parsed.path == "/v1/files" and query.get("cursor", cursor) == cursor else 400
                visible = [r for r in json.loads(ledger.read_text())
                           if all(r[k] == v for k, v in query.items() if k in ("linked_to", "status"))]
                start = 2 if "cursor" in query else 0
                count = int(query.get("limit", "20"))
                items = [{k: v for k, v in r.items() if k != "linked_to"} for r in visible[start:start+count]]
                reply = dict(items=items, next_cursor=cursor if start+count < len(visible) else None)
                payload = json.dumps(reply).encode()
                events.append(dict(at=now(), path=parsed.path, query=query, http_status=status,
                                   served_ids=[r["id"] for r in items]))
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

        with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
            thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
            thread.start()
            cfg = root / ".subkit"
            cfg.mkdir()
            profile = dict(engine_url=f"http://127.0.0.1:{server.server_port}", api_key="synthetic", active_tenant_id=None)
            (cfg / "config.json").write_text(json.dumps(dict(active_profile="qa", profiles=dict(qa=profile))))
            (cfg / "settings.json").write_text('{"updateCheck":false}')

            def run(*flags):
                args = ["files", "list", "--json", *flags]
                proc = subprocess.run([binary, *args], cwd=root, timeout=20, capture_output=True, text=True,
                                      env=dict(HOME=tmp, PATH=os.defpath, NO_COLOR="1", NO_UPDATE_CHECK="1"))
                calls.append(dict(at=now(), args=args, exit=proc.returncode, stdout=proc.stdout, stderr=proc.stderr))
                return json.loads(proc.stdout)

            problem = None
            try:
                if goal == PAGE:
                    expected = [r["id"] for r in rows]
                    first = run("--limit", "2")
                    checkpoint = root / "checkpoint.json"
                    checkpoint.write_text(json.dumps(first))
                    saved = json.loads(checkpoint.read_text())
                    following = saved.get("next_cursor")
                    second = run("--limit", "2", "--cursor", following) if following else {}
                    observed = [r["id"] for page in (saved, second) for r in page.get("items", [])]
                    ok = (observed == expected and following == cursor and second.get("next_cursor") is None
                          and len(events) == 2 and events[1]["query"].get("cursor") == cursor)
                else:
                    expected = [rows[1]["id"]]
                    page = run("--linked-to", owners[0], "--status", "failed")
                    observed = [r["id"] for r in page["items"]]
                    ok = (observed == expected and len(events) == 1 and events[0]["query"].get("linked_to") == owners[0]
                          and events[0]["query"].get("status") == "failed")
                status = "passed" if ok and all(c["exit"] == 0 for c in calls) else "failed"
            except (OSError, ValueError, KeyError, subprocess.TimeoutExpired) as error:
                status, problem, observed = "inconclusive", type(error).__name__, []
            finally:
                server.shutdown()
                thread.join()
    return dict(started=stamp, finished=now(), status=status, blocker=problem, ledger=rows,
                expected_ids=expected, observed_ids=observed, http=events, calls=calls)


if __name__ == "__main__":
    binary = str(Path(sys.argv[1]).resolve(strict=True))
    dest = Path(sys.argv[2])
    results = {}
    for goal in (PAGE, TRIAGE):
        results[goal] = {"first": trial(binary, goal)}
        dest.write_text(json.dumps(results, indent=2))
        if results[goal]["first"]["status"] == "failed":
            results[goal]["retest"] = trial(binary, goal)
            dest.write_text(json.dumps(results, indent=2))
