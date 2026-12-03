"""Run signed CLI inbox handoffs against a synthetic disk-backed receiver."""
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
from urllib.parse import urlsplit, parse_qsl

RESUME, ACK = ["cli-resume-notification-inbox-after-restart","cli-acknowledge-only-reviewed-inbox-items"]


def now():
    return datetime.now(timezone.utc).isoformat()


def trial(binary, goal):
    started = now()
    base = uuid.uuid4().int % 1000000 + 10
    ids = [base, base + 2, base + 5]
    events, calls = [], []
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        ledger = root / "inbox.json"

        def item(i):
            return dict(id=i, severity="warn", event_type="task.created", event_payload=None, actionable=True,
                        resource_type=None, resource_id=None, read=False, read_at=None, created_at=now())

        def load_rows():
            return json.loads(ledger.read_text())

        ledger.write_text(json.dumps([item(i) for i in ids[:2]]))

        class Receiver(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def reply(self, payload, **journal):
                data = json.dumps(payload).encode()
                events.append(dict(time=now(), method=self.command, path=self.path, status=200, **journal))
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                request = urlsplit(self.path)
                if request.path != "/v1/notifications/inbox":
                    self.send_error(404)
                    return
                since = int(dict(parse_qsl(request.query)).get("since", "0"))
                rows = load_rows()
                selected = [r for r in rows if r["id"] > since]
                unread = sum(not r["read"] for r in rows)
                self.reply(dict(items=selected, cursor=selected[-1]["id"] if selected else since,
                                unread_count=unread, actionable_unread_count=unread), since=since)

            def do_POST(self):
                if self.path != "/v1/notifications/inbox/ack":
                    self.send_error(404)
                    return
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                rows = load_rows()
                changed = [r for r in rows if r["id"] <= body["up_to_cursor"] and not r["read"]]
                for r in changed:
                    r.update(read=True, read_at=now())
                ledger.write_text(json.dumps(rows))
                self.reply(dict(acked=len(changed)), body=body)

        with ThreadingHTTPServer(("127.0.0.1", 0), Receiver) as server:
            thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
            thread.start()
            cfg = root / ".subkit"
            cfg.mkdir()
            profile = dict(engine_url=f"http://127.0.0.1:{server.server_port}", api_key="synthetic", active_tenant_id=None)
            (cfg / "config.json").write_text(json.dumps(dict(active_profile="qa", profiles=dict(qa=profile))))
            (cfg / "settings.json").write_text('{"updateCheck":false}')

            def invoke(verb):
                args = ["notifications", "inbox"] + ([verb] if verb else []) + ["--json"]
                proc = subprocess.run([binary, *args], cwd=tmp, timeout=20, text=True, capture_output=True,
                                      env=dict(HOME=tmp, PATH=os.defpath, NO_COLOR="1", NO_UPDATE_CHECK="1"))
                calls.append(dict(time=now(), args=args, exit=proc.returncode, stdout=proc.stdout, stderr=proc.stderr))
                return json.loads(proc.stdout)

            def output_ids(payload):
                items = payload if isinstance(payload, list) else payload["items"]
                return [r["id"] for r in items]

            status, problem = "inconclusive", None
            try:
                reviewed = output_ids(invoke(None))
                ledger.write_text(json.dumps(load_rows() + [item(ids[2])]))
                if reviewed == ids[:2] and calls[0]["exit"] == 0:
                    if goal == RESUME:
                        seen = output_ids(invoke(None))
                        ok = seen == ids[2:] and events[-1].get("since") == ids[1]
                    else:
                        result = invoke("ack")
                        ok = (events[-1].get("body") == {"up_to_cursor": ids[1]} and result.get("acked") == 2
                              and [r["read"] for r in load_rows()] == [True, True, False])
                    status = "passed" if ok and calls[-1]["exit"] == 0 else "failed"
                else:
                    problem = "Initial list did not establish the reviewed pair"
            except json.JSONDecodeError as exc:
                problem = type(exc).__name__
                if len(calls) == 2 and calls[-1]["exit"] == 0 and events and goal == ACK:
                    raw = calls[-1]["stdout"].strip()
                    try:
                        first, end = json.JSONDecoder().raw_decode(raw)
                        trailing = json.loads(raw[end:].strip())
                        if isinstance(first, (dict, list)) and isinstance(trailing, (dict, list)):
                            status = "failed"
                            problem = "ack --json emitted two JSON documents"
                    except ValueError:
                        pass
            except (OSError, ValueError, TypeError, KeyError, subprocess.TimeoutExpired) as exc:
                problem = type(exc).__name__
            finally:
                server.shutdown()
                thread.join()
            return dict(started=started, finished=now(), status=status, blocker=problem, seed_ids=ids,
                        http=events, calls=calls, independent_ledger=load_rows())


if __name__ == "__main__":
    binary = str(Path(sys.argv[1]).resolve(strict=True))
    output = Path(sys.argv[2])
    results = {}
    for goal in (RESUME, ACK):
        results[goal] = {"first": trial(binary, goal)}
        output.write_text(json.dumps(results, indent=2))
        if results[goal]["first"]["status"] == "failed":
            results[goal]["retest"] = trial(binary, goal)
            output.write_text(json.dumps(results, indent=2))
