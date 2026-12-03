"""Verify signed SubKit CLI binary output with an independent ZIP reader."""
import datetime
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def sha(data):
    return hashlib.sha256(data).hexdigest()

def inspect(stream):
    data = stream.read()
    result = {"size":len(data),"sha256":sha(data)}
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            result.update(crc_error=archive.testzip(),receipt=archive.read("receipt.txt").decode())
    except (ValueError,KeyError,zipfile.BadZipFile) as error:
        result["error"] = type(error).__name__
    return result

def trial(binary):
    receipt = uuid.uuid4().hex
    fid = "fid_" + receipt
    path = "/v1/files/" + fid
    buf = io.BytesIO()
    with zipfile.ZipFile(buf,"w") as archive:
        archive.writestr("receipt.txt",receipt)
        archive.writestr("attachment.bin",bytes(range(256))*16384)
    data = buf.getvalue()
    expected = inspect(io.BytesIO(data))
    log = {"started":now(),"requests":[],"expected":expected,"file_id":fid}
    class Receiver(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == path:
                body = json.dumps(dict(id=fid,status="ready",filename="receipts.zip",content_type="application/zip",
                    size_bytes=len(data),sha256=expected["sha256"],scan_result=None,created_at=log["started"],
                    updated_at=log["started"],deleted_at=None)).encode()
                content_type = "application/json"
            elif self.path == path+"/content":
                body,content_type = data,"application/zip"
            else:
                self.send_error(404)
                return
            log["requests"].append({"at":now(),"path":self.path,"status":200,"bytes":len(body)})
            self.send_response(200)
            self.send_header("Content-Type",content_type)
            self.send_header("Content-Length",str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        def log_message(self,*args):
            pass
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1",0),Receiver) as server:
        thread = threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            root = Path(tmp)
            work = root/"out"
            work.mkdir()
            conf = root/".subkit"
            conf.mkdir()
            url = "http://127.0.0.1:"+str(server.server_port)
            (conf/"config.json").write_text(json.dumps({"active_profile":"qa","profiles":{"qa":{"engine_url":url,"api_key":"synthetic","active_tenant_id":None}}}))
            (conf/"settings.json").write_text('{"updateCheck":false}')
            env = {"HOME":tmp,"PATH":os.defpath,"NO_COLOR":"1","NO_UPDATE_CHECK":"1"}
            argv = ["files","download",fid,"--output","-"]
            with tempfile.TemporaryFile() as errors, subprocess.Popen([binary,*argv],stdout=subprocess.PIPE,stderr=errors,cwd=work,env=env) as cli:
                reader = subprocess.run([sys.executable,str(Path(__file__).resolve()),"--read"],stdin=cli.stdout,
                                        capture_output=True,text=True,timeout=30)
                cli.stdout.close()
                exit_code = cli.wait(timeout=15)
                errors.seek(0)
                log["stderr"]=errors.read(1200).decode(errors="replace").replace(tmp,"<fixture>")
                log.update(argv=argv,cli_exit=exit_code,reader_exit=reader.returncode,observed=json.loads(reader.stdout),
                           local_files=sorted(p.name for p in work.iterdir()))
            passed = (exit_code==0 and reader.returncode==0 and log["observed"]==expected and not log["local_files"]
                      and [r["path"] for r in log["requests"]]==[path,path+"/content"])
            log["status"]="passed" if passed else "failed"
            if not passed:
                control = subprocess.run([binary,"files","download",fid,"--output","control.zip"],cwd=work,env=env,
                                         capture_output=True,text=True,timeout=30)
                saved=work/"control.zip"
                log["control"]={"exit":control.returncode,"stderr":control.stderr[:1200],"file_sha256":sha(saved.read_bytes()) if saved.exists() else None}
                if log["control"]["file_sha256"]!=expected["sha256"] or control.returncode:
                    log["status"]="inconclusive"
        except (OSError,subprocess.TimeoutExpired,ValueError) as exc:
            log.update(status="inconclusive",blocker=type(exc).__name__)
        finally:
            server.shutdown()
            thread.join()
    log["finished"]=now()
    return log

if __name__=="__main__":
    if sys.argv[1]=="--read":
        print(json.dumps(inspect(sys.stdin.buffer)))
    else:
        binary=str(Path(sys.argv[1]).resolve())
        out=Path(sys.argv[2])
        result={"first":trial(binary)}
        out.write_text(json.dumps(result,indent=2))
        if result["first"]["status"]=="failed":
            result["retest"]=trial(binary)
            out.write_text(json.dumps(result,indent=2))
