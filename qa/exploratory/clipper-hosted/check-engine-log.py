#!/usr/bin/env python3
"""Match each operation the Clipper journey claims against the timestamped Engine log.

Evidence quality rule 1: the sanitized Engine log (qa/cloud/audit-engine-evidence.py)
must contain a request.completed event with the same method, route and status inside
the claim's client-side window and inside the journey's run window.

usage: check-engine-log.py <engine.jsonl> <receipts.json> <output.json>
"""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

# A passed journey must have evidenced every one of these operations.
REQUIRED_FOR_PASS = {
    "connection check", "collect clip", "curator reads item", "prepare proposal (API)",
    "curator confirms proposal", "observer reads proposal", "observer reads knowledge",
    "observer searches knowledge",
}
EARLY, LATE = timedelta(seconds=1), timedelta(seconds=3)


def instant(value):
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def check(events, receipts):
    window = receipts.get("window") or {}
    if not window.get("started_at") or not window.get("finished_at"):
        return {"verified": False, "reason": "journey run window missing"}
    start, finish = instant(window["started_at"]), instant(window["finished_at"])
    completed = [event for event in events if event.get("action") == "request.completed"
                 and event.get("ts") and start - EARLY <= instant(event["ts"]) <= finish + LATE]
    unmatched, matched = [], []
    for claim in receipts.get("engineClaims", []):
        low, high = instant(claim["started_at"]) - EARLY, instant(claim["finished_at"]) + LATE
        for index, event in enumerate(completed):
            if ((event.get("method"), event.get("path"), event.get("status"))
                    == (claim["method"], claim["path"], claim["status"])
                    and low <= instant(event["ts"]) <= high):
                matched.append({**claim, "engine_ts": event["ts"]})
                del completed[index]
                break
        else:
            unmatched.append(claim)
    claimed = {claim["operation"] for claim in receipts.get("engineClaims", [])}
    missing = sorted(REQUIRED_FOR_PASS - claimed) if receipts.get("status") == "passed" else []
    verified = bool(matched) and not unmatched and not missing
    return {
        "verified": verified,
        "window": window,
        "engine_events_in_window": len([e for e in events if e.get("ts")
                                        and start - EARLY <= instant(e["ts"]) <= finish + LATE]),
        "claims_checked": len(receipts.get("engineClaims", [])),
        "matched": matched,
        "unmatched": unmatched,
        "missing_required_operations": missing,
        "execution_ids": [],
        "execution_note": "No workflow execution is part of this journey; intake, proposal and confirmation are request-scoped.",
    }


def main():
    engine, receipts, output = sys.argv[1:]
    events = [json.loads(line) for line in Path(engine).read_text().splitlines() if line.strip()]
    result = check(events, json.loads(Path(receipts).read_text()))
    Path(output).write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({"verified": result["verified"], "claims": result.get("claims_checked"),
                      "unmatched": len(result.get("unmatched", []))}))
    return 0 if result["verified"] else 1


if __name__ == "__main__":
    sys.exit(main())
