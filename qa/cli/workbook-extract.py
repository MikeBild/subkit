"""Run the verified Linux CLI against an isolated workbook receiver. Requires openpyxl."""
import datetime
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from openpyxl import Workbook, load_workbook

def stamp():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def digest(data):
    return hashlib.sha256(data).hexdigest()

def trial(binary):
    receipts = []
    row = {"started":stamp(), "receipts":receipts}
    value = uuid.uuid4().hex[:12]
    class Receiver(BaseHTTPRequestHandler):
        def do_POST(self):
            data = self.rfile.read(int(self.headers.get("content-length", 0)))
            event = {"at":stamp(),"method":"POST","path":self.path,"mime":self.headers.get("Content-Type"),
                     "file_header":self.headers.get("x-filename"),"sha256":digest(data)}
            try:
                book = load_workbook(io.BytesIO(data),read_only=True)
                extracted = book.active["A1"].value
                book.close()
                status = 200
            except Exception as exc:
                extracted = type(exc).__name__
                status = 422
            event.update(status=status, cell=extracted)
            receipts.append(event)
            payload = json.dumps({"rows":[[extracted]]}).encode()
            self.send_response(status)
            self.send_header("Content-Type","application/json")
            self.send_header("Content-Length",str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        def log_message(self,*args):
            pass
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1",0),Receiver) as server:
        thread = threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            root = Path(tmp)
            (root/".subkit").mkdir()
            url = "http://127.0.0.1:" + str(server.server_port)
            (root/".subkit/config.json").write_text(json.dumps({"active_profile":"qa","profiles":{"qa":{"engine_url":url,"api_key":"synthetic-test-only","active_tenant_id":None}}}))
            (root/".subkit/settings.json").write_text('{"updateCheck":false}')
            sheet = root/"東京 予算.xlsx"
            book = Workbook()
            book.active["A1"] = value
            book.save(sheet)
            book.close()
            control = root/"budget.xlsx"
            shutil.copyfile(sheet,control)
            row.update(expected_cell=value,file_sha256=digest(sheet.read_bytes()))
            def call(path):
                offset = len(receipts)
                p = subprocess.run([binary,"extract",path.name],cwd=root,env={"HOME":tmp,"PATH":os.defpath,
                    "NO_COLOR":"1","NO_UPDATE_CHECK":"1","NO_PROXY":"127.0.0.1"},text=True,capture_output=True,timeout=20)
                observed = receipts[offset:]
                try:
                    output = json.loads(p.stdout)
                except ValueError:
                    output = None
                matched = (len(observed)==1 and observed[0]["sha256"]==row["file_sha256"] and
                    observed[0]["path"]=="/v1/extract" and observed[0]["status"]==200 and observed[0]["cell"]==value)
                return {"at":stamp(),"argv":["extract",path.name],"exit":p.returncode,"stdout":p.stdout[:1500],
                        "stderr":p.stderr.replace(tmp,"<fixture>")[:1500],"requests":len(observed),
                        "ok":p.returncode==0 and matched and output=={"rows":[[value]]}}
            row["user_action"] = call(sheet)
            row["control"] = call(control)
            row["status"] = ("inconclusive" if not row["control"]["ok"] else
                             "passed" if row["user_action"]["ok"] else "failed")
        except (OSError,subprocess.TimeoutExpired) as exc:
            row.update(status="inconclusive",blocker=type(exc).__name__)
        finally:
            server.shutdown()
            thread.join()
    row["finished"] = stamp()
    return row

if __name__=="__main__":
    binary = str(Path(sys.argv[1]).resolve())
    output = Path(sys.argv[2])
    result = {"first":trial(binary)}
    output.write_text(json.dumps(result,indent=2,ensure_ascii=False))
    if result["first"]["status"]=="failed":
        result["retest"] = trial(binary)
        output.write_text(json.dumps(result,indent=2,ensure_ascii=False))
