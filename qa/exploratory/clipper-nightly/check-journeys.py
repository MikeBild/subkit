#!/usr/bin/env python3
"""Per-journey Engine-log check for the nightly Clipper suite (evidence quality rule 1).

Each journey in receipts.json carries:
  claims       operations the journey asserts, with method, path, status and a client window;
               each must match one request.completed event in the timestamped Engine log.
  forbid       operations that must NOT reach the Engine inside a window (negative legs);
               a hit turns the journey into a failed verdict.
  requiredOps  operation names a passed journey must have claimed.

usage: check-journeys.py <engine.jsonl> <receipts.json> <output.json>
Exit 0 when every journey with a verdict (passed or failed) has verified evidence.
"""
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

EARLY, LATE = timedelta(seconds=1), timedelta(seconds=3)


def instant(value):
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def completed_events(events):
    return [event for event in events if event.get("action") == "request.completed" and event.get("ts")]


def check_journey(journey, events):
    window = journey.get("window") or {}
    if not window.get("started_at") or not window.get("finished_at"):
        return {"id": journey.get("id"), "verified": False, "reason": "journey window missing"}
    start, finish = instant(window["started_at"]), instant(window["finished_at"])
    pool = [event for event in events if start - EARLY <= instant(event["ts"]) <= finish + LATE]
    matched, unmatched = [], []
    for claim in journey.get("claims", []):
        low, high = instant(claim["started_at"]) - EARLY, instant(claim["finished_at"]) + LATE
        for index, event in enumerate(pool):
            if ((event.get("method"), event.get("path"), event.get("status"))
                    == (claim["method"], claim["path"], claim["status"])
                    and low <= instant(event["ts"]) <= high):
                matched.append({**claim, "engine_ts": event["ts"]})
                del pool[index]
                break
        else:
            unmatched.append(claim)
    hits = []
    for rule in journey.get("forbid", []):
        # No slack here: the client window of a negative leg is exact on this host,
        # and widening it would pull in the neighbouring positive legs.
        low, high = instant(rule["started_at"]), instant(rule["finished_at"])
        pattern = re.compile(rule["path_regex"])
        for event in events:
            if (event.get("method") == rule["method"] and pattern.fullmatch(event.get("path") or "")
                    and ("status" not in rule or event.get("status") == rule["status"])
                    and low <= instant(event["ts"]) <= high):
                hits.append({"rule": rule.get("reason"), "method": event.get("method"),
                             "path": event.get("path"), "status": event.get("status"), "engine_ts": event["ts"]})
    claimed_ops = {claim.get("operation") for claim in journey.get("claims", [])}
    missing = sorted(set(journey.get("requiredOps", [])) - claimed_ops) if journey.get("status") == "passed" else []
    verified = not unmatched and not missing and (bool(matched) or not journey.get("claims"))
    verdict = journey.get("status")
    if hits and verdict == "passed":
        verdict = "failed"
    return {
        "id": journey.get("id"),
        "harness_status": journey.get("status"),
        "verdict": verdict,
        "verified": verified,
        "claims_checked": len(journey.get("claims", [])),
        "matched": matched,
        "unmatched": unmatched,
        "missing_required_operations": missing,
        "forbidden_hits": hits,
        "forbid_rules_checked": len(journey.get("forbid", [])),
    }


def check(events, receipts):
    events = completed_events(events)
    journeys = [check_journey(journey, events) for journey in receipts.get("journeys", [])]
    with_verdict = [j for j in journeys if j.get("verdict") in {"passed", "failed"}]
    return {
        "schema_version": 1,
        "verified": bool(with_verdict) and all(j["verified"] for j in with_verdict),
        "engine_request_events": len(events),
        "journeys": journeys,
        "execution_note": "No workflow execution is part of these journeys; intake calls are request-scoped.",
    }


def main():
    engine, receipts, output = sys.argv[1:]
    events = [json.loads(line) for line in Path(engine).read_text().splitlines() if line.strip()]
    result = check(events, json.loads(Path(receipts).read_text()))
    Path(output).write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({"verified": result["verified"],
                      "verdicts": {j["id"]: j.get("verdict") for j in result["journeys"]}}))
    return 0 if result["verified"] else 1


if __name__ == "__main__":
    sys.exit(main())
