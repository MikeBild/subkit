"""Released CLI portability fixture. Requires two disposable bootstrapped loopback stacks."""
import datetime as dt
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.request
from urllib.parse import urlparse
import uuid

from playwright.sync_api import sync_playwright

a,b,out,binary=map(lambda value:Path(value).resolve(),sys.argv[1:])
out.mkdir(parents=True,exist_ok=True)
record={"timeline":[],"goals":{}}
def log(event,**values):
    record["timeline"].append(dict(event=event,at=dt.datetime.now(dt.timezone.utc).isoformat(),**values))
    (out/"evidence.json").write_text(json.dumps(record,ensure_ascii=False,indent=2)+"\n")

def json_file(name,value):
    p=out/name
    p.write_text(json.dumps(value,ensure_ascii=False,indent=2)+"\n")
    return p

class Workspace:
    def __init__(self,path):
        self.label=path.name
        self.origin=(path/"origin").read_text().strip()
        self.key=(path/"key").read_text().strip()
        assert urlparse(self.origin).hostname=="127.0.0.1"
        identity=self.get("/v1/identity/whoami")
        self.tenant=identity["tenant_id"]
        self.env={k:v for k,v in os.environ.items() if not k.startswith("SUBKIT_")}
        self.env.update(SUBKIT_ENGINE_URL=self.origin,SUBKIT_API_KEY=self.key,SUBKIT_TENANT=self.tenant,
                        NO_COLOR="1",NO_UPDATE_CHECK="1")
    def get(self,path):
        req=urllib.request.Request(self.origin+path,headers={"Authorization":"Bearer "+self.key})
        with urllib.request.urlopen(req,timeout=20) as response:
            return json.load(response)
    def cli(self,*args,expect=0):
        args=tuple(map(str,args))
        p=subprocess.run([binary,*args],env=self.env,capture_output=True,text=True,timeout=45)
        clean=lambda x: re.sub(r"\x1b\[[0-9;]*m","",x).replace(self.key,"[REDACTED]")
        log("cli",workspace=self.label,argv=[Path(arg).name if arg.startswith(str(out)) else arg for arg in args],
            exit=p.returncode,stdout=clean(p.stdout),stderr=clean(p.stderr))
        assert (p.returncode==0)==(expect==0),(args,p.returncode)
        return p.stdout
    def snapshot(self,wid):
        item=self.get(f"/v1/workflows/{wid}")
        versions=self.get(f"/v1/workflows/{wid}/history")
        grants=self.get(f"/v1/workflows/{wid}/execution-authorities")["items"]
        return dict(workflow={k:item.get(k) for k in ("id","name","slug","description","tags","definition","current_version","current_version_id","draft_version_id")},
                    versions=versions,authorities=[{k:g.get(k) for k in ("id","workflow_version_id","execution_environment","state","status")} for g in grants])
    def approve(self,wid,version):
        preview=self.get(f"/v1/workflows/{wid}/versions/{version}/authority-preview?environment=dev")
        bounds=preview["suggested_bounds"]
        body=dict(workflow_version_id=version,expected_manifest_digest=preview["digest"],execution_environment="dev",
            valid_from=bounds["valid_from"],valid_until=min(dt.datetime.fromisoformat(bounds["valid_until"]),
            dt.datetime.now(dt.timezone.utc)+dt.timedelta(minutes=15)).isoformat(),max_runs=1,start_run=False)
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get("QA_CHROMIUM_EXECUTABLE","/usr/bin/chromium"),args=["--no-sandbox"])
            page=browser.new_page()
            page.goto(self.origin,wait_until="domcontentloaded")
            page.get_by_test_id("auth-provider-api-key").click()
            field=page.locator('input[name="api_key"]')
            field.fill(self.key)
            field.locator('xpath=ancestor::form').locator('button[type="submit"]').click()
            field.wait_for(state="hidden")
            result=page.evaluate("""async ({path,body})=>{
                const session=await (await fetch('/v1/cockpit/bootstrap')).json();
                const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','x-subkit-csrf':session.csrf_token},body:JSON.stringify(body)});
                const data=await response.json();return {http:response.status,id:data.id,code:data.code};
            }""",{"path":f"/v1/workflows/{wid}/execution-authorities","body":body})
            browser.close()
        log("source_grant",**result)
        assert result["http"]==201
        return result["id"]

def answer(stdout):
    for line in stdout.splitlines():
        if line.startswith("{"):
            try:
                item,_=json.JSONDecoder().raw_decode(stdout[stdout.index(line):])
                if "id" in item: return item
            except json.JSONDecodeError:
                continue
    raise ValueError("No workflow object on CLI stdout")

left,right=Workspace(a),Workspace(b)
assert left.tenant!=right.tenant and left.origin!=right.origin
log("isolated_workspaces",source_tenant=left.tenant,destination_tenant=right.tenant)
left.cli("--version")
left.cli("workflows","--help")
left.cli("tasks","--help")
description="Check the synthetic batch before filing.\nKeep the second line verbatim.\nReturn a deterministic number."
name="Portability QA "+uuid.uuid4().hex[:8]
author=dict(name=name,slug=name.lower().replace(" ","-"),description=description,tags=["qa-synthetic","portability"],
            steps=[dict(id="result",kind="transform",expression="return 17;")])
authored=json_file("authored.json",author)
left.cli("workflows","validate",authored)
source_id=answer(left.cli("workflows","create","--file",authored,"--json"))["id"]
src=left.snapshot(source_id)
grant=left.approve(source_id,src["workflow"]["current_version_id"])
src=left.snapshot(source_id)
assert [x["id"] for x in src["authorities"]]==[grant]

# Get is a read representation, not a dedicated export. Save the supported definition only.
source_cli=answer(left.cli("workflows","get",source_id))
assert source_cli["definition"]==src["workflow"]["definition"]
portable=source_cli["definition"]
json_file("portable-definition.json",portable)
edited={**portable,"name":name+" copy"}
assert {key for key in edited if edited[key]!=portable[key]}=={"name"}
edited_path=json_file("edited-definition.json",edited)
right.cli("workflows","validate",edited_path)
dest_id=answer(right.cli("workflows","create","--file",edited_path,"--json"))["id"]
first=right.snapshot(dest_id)
assert dest_id!=source_id
left_again=answer(left.cli("workflows","get",source_id))
right_again=answer(right.cli("workflows","get",dest_id))
log("transfer_readback",source=src,destination=first,source_cli_id=left_again["id"],destination_cli_id=right_again["id"],
    tags_in_authored_file=author["tags"],source_tags=src["workflow"]["tags"],tags_in_definition=portable.get("tags"))
cmp_fields=dict(name=right_again["name"]==edited["name"],description=src["workflow"]["description"]==description==first["workflow"]["description"],
                transform=first["workflow"]["definition"]["steps"]==portable["steps"],
                fresh_version=first["workflow"]["current_version_id"]!=src["workflow"]["current_version_id"],
                fresh_authority=not first["authorities"] and left.snapshot(source_id)==src,
                public_readback=right_again["definition"]==first["workflow"]["definition"])
record["goals"]["workflow-file-transfer"]=dict(expected="Save the public definition in a different workspace with one intentional name edit; confirm field readback and scoped approval separation.",actual=cmp_fields,status="passed" if all(cmp_fields.values()) else "failed")

invalid={**edited,"steps":[{**edited["steps"][0],"expression":17}]}
bad=json_file("invalid-definition.json",invalid)
right.cli("workflows","validate",bad,expect=1)
right.cli("workflows","update",dest_id,"--file",bad,"--json",expect=1)
after_bad=right.snapshot(dest_id)
log("invalid_file_readback",destination=after_bad)
repaired={**edited,"steps":[{**edited["steps"][0],"expression":"return 29;"}]}
good=json_file("repaired-definition.json",repaired)
right.cli("workflows","validate",good)
right.cli("workflows","update",dest_id,"--file",good,"--json")
final=right.snapshot(dest_id)
fresh=answer(right.cli("workflows","get",dest_id))
log("repair_readback",destination=final,source=left.snapshot(source_id))
repair=dict(invalid_kept_version_and_history=after_bad==first,
  repair_rotated_version=final["workflow"]["current_version"]==first["workflow"]["current_version"]+1,
  repair_visible=fresh["definition"]["steps"][0]["expression"]=="return 29;",
  source_untouched=left.snapshot(source_id)==src,authorities_still_empty=not final["authorities"])
record["goals"]["reject-and-repair-workflow-file"]=dict(expected="Reject invalid file before changing saved state; a repaired definition creates a new readable version.",actual=repair,status="passed" if all(repair.values()) else "failed")
log("completed")
sys.exit(0 if all(goal["status"]=="passed" for goal in record["goals"].values()) else 1)
