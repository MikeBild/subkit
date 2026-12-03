"""Observe a real release schedule. QA_RUNTIME must point to a disposable loopback stack."""
import datetime as dt
import json
import os
from pathlib import Path
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

from playwright.sync_api import sync_playwright

runtime = Path(os.environ["QA_RUNTIME"])
origin = (runtime / "origin").read_text().strip()
assert urllib.parse.urlparse(origin).hostname == "127.0.0.1"
key = (runtime / "key").read_text().strip()
evidence = runtime / "scheduled-evidence.json"
result = {"timeline": [], "status": "inconclusive", "cron": "* * * * *", "zone": "UTC"}
now = lambda: dt.datetime.now(dt.timezone.utc)
minute = lambda d: d.replace(second=0, microsecond=0) + dt.timedelta(minutes=1)

def stamp(value):
    return dt.datetime.fromisoformat(value)

def log(event, **data):
    result["timeline"].append({"event":event,"at":now().isoformat(),**data})
    evidence.write_text(json.dumps(result,indent=2)+"\n")
    print(event,flush=True)

def public(path, expected, method="GET", data=None):
    req=urllib.request.Request(origin+path,method=method,
      data=json.dumps(data).encode() if data is not None else None,
      headers={"Authorization":"Bearer "+key,"Content-Type":"application/json"})
    try:
        response=urllib.request.urlopen(req,timeout=15)
    except urllib.error.HTTPError as exc:
        response=exc
    with response:
        body=json.load(response)
        if response.status!=expected:
            log("unexpected_http",path=path,status=response.status,code=body.get("code"))
            raise RuntimeError("Unexpected HTTP status")
        return body

def grant(wid, version, activation, preview):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get("QA_CHROMIUM_EXECUTABLE","/usr/bin/chromium"),args=["--no-sandbox"])
        page=browser.new_page()
        page.goto(origin,wait_until="domcontentloaded")
        page.get_by_test_id("auth-provider-api-key").click()
        field=page.locator('input[name="api_key"]')
        field.fill(key)
        field.locator('xpath=ancestor::form').locator('button[type="submit"]').click()
        field.wait_for(state="hidden")
        bounds=preview["suggested_bounds"]
        payload=dict(workflow_version_id=version,execution_environment="dev",
            expected_manifest_digest=preview["digest"],valid_from=bounds["valid_from"],
            valid_until=min(stamp(bounds["valid_until"]),now()+dt.timedelta(minutes=15)).isoformat(),
            max_runs=4,start_run=False)
        if activation: payload["activation"]={"expected_current_version_id":None}
        response=page.evaluate("""async ({path,payload})=>{
          const session=await (await fetch('/v1/cockpit/bootstrap')).json();
          const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','x-subkit-csrf':session.csrf_token},body:JSON.stringify(payload)});
          return {status:response.status,data:await response.json()};
        }""",{"path":f"/v1/workflows/{wid}/execution-authorities","payload":payload})
        browser.close()
    log("authority",http=response["status"],id=response["data"].get("id"),code=response["data"].get("code"),max_runs=4,valid_until=payload["valid_until"])
    if response["status"]!=201: raise RuntimeError("Scoped browser grant failed")

def compact(value, keys):
    return {k:value[k] for k in keys if k in value}

def executions(wid):
    data=public(f"/v1/executions?workflow_id={wid}&limit=50",200)
    return [compact(row,("id","workflow_id","status","request_source","created_at","started_at","finished_at","execution_authority_id")) for row in data["items"]]

def occurrences(wid):
    data=public(f"/v1/workflows/{wid}/schedule-occurrences",200)
    return [compact(row,("id","schedule_id","workflow_id","execution_id","due_at","last_due_at","started_at","state","reason_code","skipped_count","run_outcome")) for row in data["items"]]

def await_run(wid, known, deadline):
    while now()<deadline:
        rows=executions(wid)
        history=occurrences(wid)
        candidate=[r for r in rows if r["id"] not in known and r["status"]=="succeeded"]
        if candidate and all(any(h.get("execution_id")==r["id"] for h in history) for r in candidate):
            return candidate,history
        time.sleep(2)
    log("observation_timeout",executions=rows,occurrences=history)
    raise RuntimeError("No completed execution and linked occurrence within observation window")

def check_join(wid,sid,execution,history):
    matching=[h for h in history if h.get("execution_id")==execution["id"]]
    assert len(matching)==1
    occurrence=matching[0]
    assert occurrence["schedule_id"]==sid and occurrence["workflow_id"]==wid
    detail=public(f"/v1/executions/{execution['id']}",200)
    log("readback",occurrence=occurrence,execution=compact(detail,("id","workflow_id","status","request_source","result","output","execution_authority_id")))
    assert detail["id"]==execution["id"] and detail["workflow_id"]==wid and detail["status"]=="succeeded"
    assert detail["request_source"]=="scheduler"
    return occurrence

sid=None
log("begin")
try:
    suffix=uuid.uuid4().hex[:10]
    wf=public("/v1/workflows",201,"POST",dict(name=f"Schedule QA {suffix}",slug=f"schedule-qa-{suffix}",
        input_schema={"type":"object"},steps=[{"id":"result","kind":"transform","expression":"return 17;"}]))
    wid=wf["id"]
    wd=public(f"/v1/workflows/{wid}",200)
    version=wd.get("current_version_id") or wd.get("draft_version_id") or wf.get("version_id")
    assert version
    preview=public(f"/v1/workflows/{wid}/versions/{version}/authority-preview?environment=dev",200)
    grant(wid,version,not wd.get("current_version_id"),preview)
    baseline=executions(wid)
    assert not baseline and not occurrences(wid)
    log("baseline",workflow_id=wid,version_id=version,executions=baseline)
    create=public("/v1/schedules",201,"POST",dict(workflow_id=wid,cron="* * * * *",timezone="UTC",execution_mode="dev",input={}))
    sid=create["id"]
    assert create["workflow_id"]==wid and not create["paused"]
    log("created",schedule=compact(create,("id","workflow_id","cron","timezone","paused","created_at","next_run_at","automation_readiness")))
    first,history=await_run(wid,set(),now()+dt.timedelta(seconds=95))
    assert len(first)==1
    h0=check_join(wid,sid,first[0],history)
    paused=public(f"/v1/schedules/{sid}",200,"PUT",{"paused":True})
    paused_at=now()
    assert paused["paused"] and paused["id"]==sid
    pause_rows=executions(wid)
    pause_ids={r["id"] for r in pause_rows}
    in_flight=[r for r in pause_rows if r["status"] not in ("succeeded","failed","aborted","cancelled")]
    due_one=minute(paused_at)
    due_two=due_one+dt.timedelta(minutes=1)
    log("pause_ack",schedule_id=sid,in_flight=in_flight,executions=pause_rows,
        due=[due_one.isoformat(),due_two.isoformat()])
    while now()<due_two+dt.timedelta(seconds=5):
        rows=executions(wid)
        if {r["id"] for r in rows}-pause_ids:
            log("unexpected_execution_while_paused",executions=rows,occurrences=occurrences(wid))
            raise AssertionError("New execution while paused")
        time.sleep(min(4,max(.1,(due_two+dt.timedelta(seconds=5)-now()).total_seconds())))
    paused_rows=executions(wid)
    assert {r["id"] for r in paused_rows}==pause_ids
    log("pause_readback",executions=paused_rows,occurrences=occurrences(wid))
    resumed=public(f"/v1/schedules/{sid}",200,"PUT",{"paused":False})
    resume_at=now()
    assert not resumed["paused"] and resumed["id"]==sid
    log("resume_ack",schedule_id=sid)
    next_runs,history=await_run(wid,pause_ids,resume_at+dt.timedelta(seconds=85))
    assert len(next_runs)==1
    h1=check_join(wid,sid,next_runs[0],history)
    assert h1["id"]!=h0["id"]
    # The late/merged outcome represents one execution. No connector mutates external state.
    if stamp(h1["due_at"])<resume_at:
        assert h1["reason_code"]=="merged_missed" and h1["skipped_count"]>=1, h1
    cutoff=min(minute(now())-dt.timedelta(seconds=2),now()+dt.timedelta(seconds=8))
    if cutoff>now(): time.sleep((cutoff-now()).total_seconds())
    end=executions(wid)
    assert {r["id"] for r in end}==pause_ids|{next_runs[0]["id"]}
    result["status"]="passed"
    log("end_readback",executions=end,occurrences=occurrences(wid))
finally:
    if sid:
        public(f"/v1/schedules/{sid}",200,"PUT",{"paused":True})
        log("cleanup_pause",schedule_id=sid)
