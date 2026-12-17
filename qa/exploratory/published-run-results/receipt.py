import json,sys
from pathlib import Path
ids={"declared-transformed-handoff":"cockpit-publish-transformed-dispatch-handoff","declared-summary-precedence":"cockpit-publish-first-declared-summary","long-localized-daily-report":"cockpit-limit-localized-run-result-utf8"}
report=json.loads(Path(sys.argv[1]).read_text()); tag=sys.argv[2]
if report.get("release")!=tag: raise SystemExit("release mismatch")
cases=[]
for row in report.get("goals",[]):
 raw=row.get("id"); case_id=ids.get(raw)
 if not case_id: raise SystemExit("unexpected result goal")
 observed={k:row.get(k) for k in ("approval","executionId","executionStatus","expectedBytes","publishedBytes","publishedCharacters","truncated","isExactPrefix","publishedSha256","readerHeadingVisible","readerTruncationNotice","readerSignIn","alternatePublished","error") if k in row}
 status=row.get("status")
 if status not in ("passed","failed"): status="blocked"
 cases.append({"id":case_id,"status":status,"steps":[{"id":"author-publish-reader-readback","action":"Activate the exact saved workflow in Cockpit, execute it, then reopen the run as a second member.","expected":"Published Markdown matches the declared selected output; localized output remains within the documented UTF-8 byte cap.","actual":observed,"status":status,"evidence":"published-results.json"}]})
if len(cases)!=3 or set(x["id"] for x in cases)!=set(ids.values()): raise SystemExit("missing signed published-result goals")
json.dump({"release":tag,"cases":cases},sys.stdout,indent=2);print()
