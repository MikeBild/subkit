"""Black-box Linux CLI update and rollback. Pass parent of resolver-verified v12.1.{5,6}/evidence and an output file."""
import datetime
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
PIN = __import__("json").loads((__import__("pathlib").Path(__file__).resolve().parents[2] / "qa/coverage/release-pin.json").read_text())

ROOT = Path(sys.argv[1]).resolve()
OUTPUT = Path(sys.argv[2])
ASSETS = {"subkit":"subkit-linux-x64","subkit.LICENSE":"LICENSE","subkit.THIRD_PARTY_NOTICES.txt":"THIRD_PARTY_NOTICES.txt"}
CURRENT, PREVIOUS = [item.removeprefix("v") for item in sys.argv[3:]] if len(sys.argv) > 3 else (PIN["tag"].removeprefix("v"), (PIN.get("previous") or [{"tag": "v0.0.0"}])[-1]["tag"].removeprefix("v"))
ALIGN = "cli-align-installed-version-to-older-engine"
ROLLBACK = "cli-restore-retained-release-after-update"

def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def trial(goal):
    start, offered = (CURRENT, PREVIOUS) if goal == ALIGN else (PREVIOUS, CURRENT)
    receipts = []
    row = {"goal":goal,"started":now(),"initial":start,"engine_version":offered,"http":receipts,"calls":[],"checks":[]}
    def folder(version):
        return ROOT/("v"+version)/"evidence"
    class Engine(BaseHTTPRequestHandler):
        def serve(self,head=False):
            path = self.path
            asset = path.removeprefix("/install/")
            if path == "/health":
                data = json.dumps({"version":offered,"status":"ok","service":"subkit"}).encode()
                self.send_response(200)
                self.send_header("Content-Type","application/json")
                self.send_header("Content-Length",str(len(data)))
                self.end_headers()
                if not head:self.wfile.write(data)
            elif path.startswith("/install/") and asset in [*ASSETS.values(),"SHA256SUMS","SHA256SUMS.sig"]:
                file = folder(offered)/asset
                self.send_response(200)
                self.send_header("Content-Length",str(file.stat().st_size))
                self.end_headers()
                if not head:
                    with file.open("rb") as stream:shutil.copyfileobj(stream,self.wfile)
            else:
                self.send_error(404)
                receipts.append({"at":now(),"method":self.command,"path":path,"status":404})
                return
            receipts.append({"at":now(),"method":self.command,"path":path,"status":200})
        def do_GET(self):self.serve()
        def do_HEAD(self):self.serve(True)
        def log_message(self,*args):pass
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1",0),Engine) as server:
        thread = threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            home = Path(tmp)
            dest = home/"bin"
            dest.mkdir()
            for name,asset in ASSETS.items():
                shutil.copyfile(folder(start)/asset,dest/name)
            binary = dest/"subkit"
            binary.chmod(0o755)
            base = "http://127.0.0.1:"+str(server.server_port)
            config = home/".subkit"
            config.mkdir()
            (config/"settings.json").write_text('{"updateCheck":false}')
            (config/"config.json").write_text(json.dumps({"active_profile":"qa","profiles":{"qa":{"engine_url":base,"api_key":"","active_tenant_id":None}}}))
            env={"HOME":tmp,"PATH":os.defpath,"NO_UPDATE_CHECK":"1","NO_COLOR":"1","SUBKIT_RELEASES_URL":base+"/unused"}
            def call(*args):
                res=subprocess.run([binary,*args],cwd=home,env=env,capture_output=True,text=True,timeout=60)
                row["calls"].append({"at":now(),"argv":args,"exit":res.returncode,"stdout":res.stdout.replace(tmp,"<fixture>"),"stderr":res.stderr.replace(tmp,"<fixture>")})
                return res
            def check(version):
                r=call("--version")
                hashes={}
                expected=json.loads((folder(version)/"release.json").read_text())["asset_digests"]
                for name in ASSETS:
                    with (dest/name).open("rb") as stream:
                        hashes[name]="sha256:"+hashlib.file_digest(stream,"sha256").hexdigest()
                ok=r.returncode==0 and r.stdout.strip()==version and all(hashes[n]==expected[a] for n,a in ASSETS.items())
                row["checks"].append({"at":now(),"expected_version":version,"hashes":hashes,"ok":ok})
                return ok
            if not check(start):raise RuntimeError("starting fixture failed version or digest check")
            update=call("update","--match-engine")
            reached=check(offered)
            if goal==ROLLBACK and not (update.returncode==0 and reached):
                raise RuntimeError("prior matching update did not establish rollback prerequisite")
            if goal==ROLLBACK:
                rollback=call("update","--rollback")
                passed=check(start) and rollback.returncode==0
            else:
                passed=reached and update.returncode==0
            row["status"]="passed" if passed else "failed"
        except (OSError,RuntimeError,subprocess.TimeoutExpired) as exc:
            row.update(status="inconclusive",blocker=str(exc).replace(tmp,"<fixture>"))
        finally:
            server.shutdown()
            thread.join()
    row["finished"]=now()
    return row

rows=[]
for goal in (ALIGN,ROLLBACK):
    row={"first":trial(goal)}
    rows.append(row)
    OUTPUT.write_text(json.dumps(rows,indent=2))
    if row["first"]["status"]=="failed":
        row["retest"]=trial(goal)
        OUTPUT.write_text(json.dumps(rows,indent=2))
