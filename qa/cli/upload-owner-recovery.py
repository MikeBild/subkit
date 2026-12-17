"""Run the signed CLI against an isolated receiver and inspect its request journal."""
import base64
import datetime
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def trial(binary):
    owner = str(uuid.uuid4())
    contents = ("Synthetic receipt " + owner).encode()
    digest = hashlib.sha256(contents).hexdigest()
    events = []
    attempts = []
    row = {"started":now(),"owner":owner,"input_sha256":digest,"journal":events,"attempts":attempts,"calls":[]}
    known = set()
    class Receiver(BaseHTTPRequestHandler):
        def parse_request(self):
            valid = super().parse_request()
            attempts.append(dict(at=now(),method=self.command,path=self.path))
            return valid
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            if self.path == "/v1/files/inline":
                data = base64.b64decode(body["content_base64"],validate=True)
                fid = "fid_"+uuid.uuid4().hex
                known.add(fid)
                reply = dict(id=fid,status="ready",filename=body["filename"],content_type=body["content_type"],
                             size_bytes=len(data),sha256=hashlib.sha256(data).hexdigest(),scan_result=None,
                             created_at=now(),updated_at=now(),deleted_at=None)
                event = {"kind":"content","id":fid,"size":len(data),"sha256":reply["sha256"]}
            elif self.path.endswith("/links") and self.path.split("/")[-2] in known:
                fid=self.path.split("/")[-2]
                reply=dict(id="link_"+uuid.uuid4().hex,file_id=fid,resource_type=body["resource_type"],
                           resource_id=body["resource_id"],slug=body.get("slug"),role=body.get("role"),created_at=now())
                event={"kind":"link","file_id":fid,"resource_type":reply["resource_type"],"resource_id":reply["resource_id"]}
            else:
                self.send_error(404)
                return
            events.append(dict(event,at=now(),path=self.path,status=200))
            payload=json.dumps(reply).encode()
            self.send_response(200)
            self.send_header("Content-Type","application/json")
            self.send_header("Content-Length",str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        def log_message(self,*args):
            pass
    with tempfile.TemporaryDirectory() as temp, ThreadingHTTPServer(("127.0.0.1",0),Receiver) as server:
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            home=Path(temp)
            cfg=home/".subkit"
            cfg.mkdir()
            url="http://127.0.0.1:"+str(server.server_port)
            (cfg/"config.json").write_text(json.dumps({"active_profile":"qa","profiles":{"qa":{"engine_url":url,"api_key":"synthetic","active_tenant_id":None}}}))
            (cfg/"settings.json").write_text('{"updateCheck":false}')
            (home/"receipt.txt").write_bytes(contents)
            def run(target):
                args=["files","upload","receipt.txt","--link-to",target,"--json"]
                offset=len(events)
                attempt_offset=len(attempts)
                proc=subprocess.run([binary,*args],cwd=home,env={"HOME":temp,"PATH":os.defpath,"NO_COLOR":"1","NO_UPDATE_CHECK":"1"},
                                    capture_output=True,text=True,timeout=20)
                row["calls"].append({"at":now(),"argv":args,"exit":proc.returncode,"stdout":proc.stdout,"stderr":proc.stderr,
                                     "event_indexes":list(range(offset,len(events)))})
                return proc,events[offset:],attempts[attempt_offset:]
            rejected,first,first_attempts=run(owner)
            accepted,second,_=run("conversation:"+owner)
            control=(accepted.returncode==0 and [e["kind"] for e in second]==["content","link"] and
                     second[0]["sha256"]==digest and second[1]["file_id"]==second[0]["id"] and
                     second[1]["resource_type"]=="conversation" and second[1]["resource_id"]==owner)
            row["receipt_before_correction"]=len(first_attempts)
            row["control_passed"]=control
            row["status"]=("inconclusive" if not control else
                           "passed" if rejected.returncode!=0 and not first_attempts else "failed")
        except (OSError,subprocess.TimeoutExpired) as exc:
            row.update(status="inconclusive",blocker=type(exc).__name__)
        finally:
            server.shutdown()
            thread.join()
    row["finished"]=now()
    return row

if __name__=="__main__":
    binary=str(Path(sys.argv[1]).resolve())
    out=Path(sys.argv[2])
    result={"first":trial(binary)}
    out.write_text(json.dumps(result,indent=2))
    if result["first"]["status"]=="failed":
        result["retest"]=trial(binary)
        out.write_text(json.dumps(result,indent=2))
