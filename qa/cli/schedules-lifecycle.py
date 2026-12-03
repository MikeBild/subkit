#!/usr/bin/env python3
"""Release-CLI schedule lifecycle journey; run only in an isolated ephemeral QA engine."""
import json, os, subprocess, sys, uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen

base=os.environ["QA_BASE"]; key=os.environ["SUBKIT_API_KEY"]
cli=os.environ.get("SUBKIT_CLI", str(Path(os.environ["QA_RUNTIME"])/"subkit-linux-x64"))
runtime=Path(os.environ["QA_RUNTIME"]); evidence=runtime/"evidence"/"cli-schedules"; evidence.mkdir(parents=True,exist_ok=True)
records=[]
def http(path, method="GET", body=None):
    data=None if body is None else json.dumps(body).encode()
    req=Request(base+path,data=data,method=method,headers={"Authorization":"Bearer "+key,"Content-Type":"application/json"})
    with urlopen(req,timeout=30) as r:
        payload=json.load(r)
        records.append({"method":method,"path":path,"status":r.status,"output":payload})
        return r.status,payload
def command(*args):
    p=subprocess.run([cli,*args,"--json"],capture_output=True,text=True,timeout=45,env={**os.environ,"SUBKIT_ENGINE_URL":base,"NO_UPDATE_CHECK":"1","NO_COLOR":"1"})
    try: out=json.loads(p.stdout)
    except json.JSONDecodeError: out={"stdout":p.stdout[-1000:],"stderr":p.stderr[-1000:]}
    records.append({"command":[*args,"--json"],"exit":p.returncode,"output":out})
    if p.returncode: raise RuntimeError("CLI failed: "+" ".join(args))
    return out
def step(case, ident, action, expected, actual, status="passed"):
    subprocess.run(["python3","qa/spec-result.py","--case",case,"--title","CLI operator manages a future development schedule","--step",ident,"--action",action,"--expected",expected,"--actual",actual,"--status",status,"--evidence","cli-schedules/schedule-lifecycle.json"],check=True)
try:
    suffix=uuid.uuid4().hex[:10]; workflow={"name":"QA schedule "+suffix,"slug":"qa-schedule-"+suffix,"input_schema":{"type":"object"},"steps":[{"id":"result","kind":"transform","expression":"return 1;"}]}
    status,wf=http("/v1/workflows","POST",workflow); assert status==201
    future=datetime.now(timezone.utc)+timedelta(days=3); cron=f"0 8 {future.day} {future.month} *"
    created=command("schedules","create","--workflow",wf["id"],"--cron",cron,"--timezone","UTC","--execution-mode","dev","--input","{}")
    assert created["paused"] is False; schedule_id=created["id"]
    step("cli-schedule-create", "create-future-dev-schedule", "Create a future UTC development schedule for an isolated workflow through the released CLI", "A non-paused schedule with returned ID and requested cron exists", json.dumps({"id":schedule_id,"paused":created["paused"],"cron":cron}))
    paused=command("schedules","pause",schedule_id); assert paused["paused"] is True
    listed=command("schedules","list","--workflow",wf["id"]); assert len(listed)==1; row=listed[0]; assert row["id"]==schedule_id; assert row["paused"] is True and row["cron"]==cron
    status,catalog=http("/v1/schedules?workflow_id="+wf["id"]); assert status==200 and len(catalog["schedules"])==1 and catalog["schedules"][0]["id"]==schedule_id and catalog["schedules"][0]["paused"] is True
    step("cli-schedule-pause-readback", "pause-and-readback", "Pause the schedule then list schedules for its workflow", "The same ID remains once with paused=true and unchanged cron", json.dumps({"id":row["id"],"paused":row["paused"],"cron":row["cron"]}))
    resumed=command("schedules","resume",schedule_id); assert resumed["paused"] is False
    listed=command("schedules","list","--workflow",wf["id"]); assert len(listed)==1; row=listed[0]; assert row["id"]==schedule_id; assert row["paused"] is False and row["cron"]==cron and row["timezone"]=="UTC"
    status,catalog=http("/v1/schedules?workflow_id="+wf["id"]); assert status==200 and len(catalog["schedules"])==1 and catalog["schedules"][0]["id"]==schedule_id and catalog["schedules"][0]["paused"] is False
    step("cli-schedule-resume-readback", "resume-and-readback", "Resume and list the same schedule", "The same ID is active with unchanged UTC cron and no duplicate", json.dumps({"id":row["id"],"paused":row["paused"],"cron":row["cron"],"timezone":row["timezone"]}))
finally:
    (evidence/"schedule-lifecycle.json").write_text(json.dumps({"records":records,"cleanup":"isolated Compose database is destroyed by caller"},indent=2)+"\n")
