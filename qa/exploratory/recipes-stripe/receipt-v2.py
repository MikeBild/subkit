import json,sys
from pathlib import Path
ids={"retry-customer-creation-once":"stripe-retry-customer-creation-once","reconcile-available-and-pending-balance":"stripe-reconcile-available-and-pending-balance","incremental-charge-watermark-no-reexport":"stripe-incremental-charge-watermark-no-reexport"}
x=json.loads(Path(sys.argv[1]).read_text());tag=sys.argv[2];out=[]
stock_status = {
    "passed": "passed",
    "not-met": "failed",
    "original-blocked-edited-variant-passed": "failed",
    "original-failed-edited-variant-passed": "failed",
}
for r in x.get("cases",[]):
 i=ids.get(r.get("id"))
 if not i: raise SystemExit("unexpected")
 s=stock_status.get(r.get("status"), "blocked")
 out.append({"id":i,"status":s,"steps":[{"id":"stock-recipe-readback","action":"Run stock Stripe recipe; retain changed controls separately.","expected":r.get("expected"),"actual":{"stock_recipes":[z for z in r.get("recipes",[]) if z.get("slot")=="released"],"changed_controls":[z for z in r.get("recipes",[]) if z.get("slot")!="released"],"observed":r.get("actual")},"status":s,"evidence":"result.json"}]})
if len(out)!=3:raise SystemExit("missing")
json.dump({"release":tag,"cases":out},sys.stdout,indent=2);print()