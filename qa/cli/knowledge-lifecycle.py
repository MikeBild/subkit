#!/usr/bin/env python3
"""Released CLI knowledge lifecycle with independent HTTP readback; synthetic data only."""
import json,os,subprocess,tempfile,uuid,urllib.request,urllib.error
from pathlib import Path
root=Path(__file__).parents[2]; runtime=Path(os.environ["QA_RUNTIME"]); cli=os.environ.get("SUBKIT_CLI",str(runtime/"subkit-linux-x64")); base=os.environ["QA_BASE"]; key=os.environ["SUBKIT_API_KEY"]; marker="qa-knowledge-"+uuid.uuid4().hex[:12]; evidence="knowledge-lifecycle.json"
env=dict(os.environ,HOME=str(runtime/"home"),SUBKIT_ENGINE_URL=base,NO_UPDATE_CHECK="1",NO_COLOR="1")
def run(*args):
 p=subprocess.run([cli,*args,"--json"],env=env,text=True,capture_output=True,check=True,timeout=60);return json.loads(p.stdout)
def http(path,method="GET"):
 q=urllib.request.Request(base+path,method=method,headers={"Authorization":"Bearer "+key})
 try:
  response=urllib.request.urlopen(q,timeout=30)
 except urllib.error.HTTPError as e:response=e
 with response:
  raw=response.read()
  return response.status,json.loads(raw) if raw else None
def record(step,action,expected,actual,status):
 subprocess.run(["python3","qa/spec-result.py","--case","cli-knowledge-lifecycle","--title","Knowledge curator lifecycle","--step",step,"--action",action,"--expected",expected,"--actual",json.dumps(actual),"--status",status,"--evidence",evidence],env=os.environ,check=True)
evidence_dir=runtime/"evidence"
evidence_dir.mkdir(parents=True,exist_ok=True)
steps=[]
def observe_http(step,path,method="GET"):
 status,body=http(path,method)
 steps.append({"step":step,"method":method,"path":path,"status":status,"payload":body})
 (evidence_dir/evidence).write_text(json.dumps(steps,indent=2)+"\n")
 return status,body

with tempfile.TemporaryDirectory() as d:
 f=Path(d)/"fixture.md";f.write_text("# "+marker+"\nInitial synthetic knowledge.")
 source=run("knowledge-sources","create","--file",str(f),"--name",marker);sid=source["id"];record("create","Create source with released CLI","CLI returns source id",{"has_id":isinstance(sid,str)},"passed")
 patched=run("knowledge-sources","patch",sid,"--name",marker+" updated");assert patched.get("name")==marker+" updated";record("change","Rename source with released CLI","updated name returned",{"name_matches":patched.get("name")==marker+" updated"},"passed")
 history=run("knowledge-sources","history",sid);assert isinstance(history,list) and history;record("history","Read version history with released CLI","one or more versions",{"count":len(history)},"passed")
 status,body=observe_http("readback","/v1/knowledge-sources/"+sid);ok=status==200 and body.get("id")==sid and body.get("name")==marker+" updated";record("readback","Read changed source through HTTP","same id and changed name",{"status":status,"same_id":body and body.get("id")==sid,"name_matches":ok},"passed" if ok else "failed")
 status,body=observe_http("delete","/v1/knowledge-sources/"+sid,"DELETE");deleted=status==200 and body=={"deleted":True};record("delete","Delete synthetic source through supported HTTP","200 with deleted=true",{"status":status,"deleted":deleted},"passed" if deleted else "failed")
 status,_=observe_http("absence","/v1/knowledge-sources/"+sid);record("absence","Confirm deleted source is unavailable","404 after deletion",{"status":status},"passed" if status==404 else "failed")
 assert ok and deleted and status==404
