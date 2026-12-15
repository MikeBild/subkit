"""Check restore refusal and recovery on an isolated, released HTTP engine."""
import base64
import hashlib
import json
import os
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, build_opener, ProxyHandler

BASE = os.environ["QA_BASE"]
client = build_opener(ProxyHandler({}))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from workspace_egress import allow_workspace_egress
def now():
    return datetime.now(timezone.utc).isoformat()

def trial(key):
    receipts = []
    started = now()
    def http(path, method="GET", body=None):
        trace = uuid.uuid4().hex
        headers = {"Authorization":"Bearer "+key, "Content-Type":"application/json",
                   "traceparent":"00-"+trace+"-"+uuid.uuid4().hex[:16]+"-01"}
        request = Request(BASE+path, data=json.dumps(body).encode() if body is not None else None,
                          method=method, headers=headers)
        try:
            response = client.open(request,timeout=15)
        except HTTPError as error:
            response = error
        with response:
            raw = response.read()
            receipts.append(dict(time=now(),route=path,method=method,status=response.status,trace=trace))
            return response.status, raw
    def obj(path,method="GET",body=None):
        code,raw=http(path,method,body)
        return code,json.loads(raw)
    contents=[uuid.uuid4().hex.encode() for _ in range(2)]
    def upload(i):
        return dict(filename="note.txt",content_type="text/plain",content_base64=base64.b64encode(contents[i]).decode())
    result=dict(started=started,receipts=receipts,status="inconclusive")
    try:
        code,row=obj("/v1/files/inline","POST",upload(0))
        assert code in (200,201) and row.get("id"),("upload",code)
        path="/v1/files/"+row["id"]
        assert obj(path+"/replace","POST",upload(1))[0]==200,"replace setup"
        def snapshot():
            code,versions=obj(path+"/versions")
            sc,raw=http(path+"/content")
            assert code==sc==200,"readback"
            storage=Path(os.environ["QA_OBJECT_ROOT"])
            objects={str(p.relative_to(storage)): hashlib.sha256(p.read_bytes()).hexdigest()
                     for p in storage.rglob("*") if p.is_file()}
            assert hashlib.sha256(raw).hexdigest() in objects.values(),"disk receiver did not contain served bytes"
            return dict(history=versions["items"],sha256=hashlib.sha256(raw).hexdigest(),objects=objects)
        before=snapshot()
        assert len(before["history"])==2 and before["sha256"]==hashlib.sha256(contents[1]).hexdigest(),"baseline"
        earlier=next(r["version"] for r in before["history"] if not r["current"])
        status,reason=obj(path+"/versions/999999/restore","POST",{})
        after=snapshot()
        ctrl,_=obj(path+f"/versions/{earlier}/restore","POST",{})
        final=snapshot()
        ok=(status==404 and '"not_found"' in json.dumps(reason) and before==after and ctrl==200
            and final["sha256"]==hashlib.sha256(contents[0]).hexdigest() and len(final["history"])==3)
        result.update(status="passed" if ok else "failed",refusal=reason,before=before,after=after,restored=final)
    except (AssertionError,KeyError,ValueError,OSError) as exc:
        result["blocker"]=str(exc)[:180]
    result["finished"]=now()
    return result

if __name__=="__main__":
    key=Path(sys.argv[1]).read_text().strip()
    allow_workspace_egress(BASE,key)
    dest=Path(sys.argv[2])
    result={"first":trial(key)}
    dest.write_text(json.dumps(result,indent=2))
    if result["first"]["status"]=="failed":
        result["retest"]=trial(key)
        dest.write_text(json.dumps(result,indent=2))
