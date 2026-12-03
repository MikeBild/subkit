import json, sys
from pathlib import Path
expected = {
 "markdown-attachment-to-searchable-source": "Original bytes, UTF-8 Markdown and the approved searchable source are preserved.",
 "recover-unsupported-attachment-without-changing-drafts": "A rejected RTF leaves the draft and existing source unchanged; a supported export is admitted.",
}
report=json.loads(Path(sys.argv[1]).read_text()); tag=sys.argv[2]
cases=[]
for row in report.get("cases",[]):
    case_id=row.get("id")
    if case_id not in expected: raise SystemExit("unexpected attachment case")
    status="passed" if row.get("status")=="passed" else "blocked"
    actual={"recorded_steps":row.get("steps",[])}
    if status=="blocked": actual["diagnostic"]=row.get("error","no conclusive journey readback")
    cases.append({"id":case_id,"status":status,"steps":[{"id":"cockpit-confirmed-readback","action":"Upload through Inbox, confirm in Cockpit, and independently read stored content/search state.","expected":expected[case_id],"actual":actual,"status":status,"evidence":"journey.json"}]})
if set(x["id"] for x in cases)!=set(expected) or len(cases)!=2: raise SystemExit("missing signed attachment goal")
json.dump({"release":tag,"cases":cases},sys.stdout,indent=2); print()
