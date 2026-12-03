"""Read back the recorded schedule execution steps using the released public API."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen

runtime=Path(os.environ["QA_RUNTIME"])
origin=(runtime/"origin").read_text().strip()
assert urlparse(origin).hostname=="127.0.0.1"
key=(runtime/"key").read_text().strip()
evidence=json.loads((runtime/"scheduled-evidence.json").read_text())
observed=[]
for event in evidence["timeline"]:
    if event["event"]!="readback":
        continue
    execution=event["execution"]["id"]
    req=Request(f"{origin}/v1/executions/{execution}/steps",headers={"Authorization":"Bearer "+key})
    with urlopen(req,timeout=15) as response:
        status=response.status
        steps=json.load(response)["items"]
    actual=[{k:row[k] for k in ("step_key","kind","status","output_preview")} for row in steps]
    observed.append({"at":datetime.now(timezone.utc).isoformat(),"execution_id":execution,"http":status,"steps":actual})
    assert actual==[{"step_key":"result","kind":"transform","status":"succeeded","output_preview":17}]
assert len(observed)==2 and len({item["execution_id"] for item in observed})==2
(runtime/"step-readback.json").write_text(json.dumps(observed,indent=2)+"\n")
