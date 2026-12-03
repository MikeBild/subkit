#!/usr/bin/env python3
"""Unit tests for check-journeys.py (run with python3 -I)."""
import importlib.util
import sys
from pathlib import Path

spec = importlib.util.spec_from_file_location("checker", Path(__file__).with_name("check-journeys.py"))
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)

T0 = "2026-11-24T23:30:00.000Z"
T1 = "2026-11-24T23:30:10.000Z"


def event(ts, method, path, status):
    return {"ts": ts, "action": "request.completed", "method": method, "path": path, "status": status}


def journey(**extra):
    base = {"id": "j", "status": "passed", "window": {"started_at": T0, "finished_at": T1},
            "claims": [{"operation": "collect clip", "method": "POST", "path": "/v1/intake/items", "status": 201,
                        "started_at": "2026-11-24T23:30:02.000Z", "finished_at": "2026-11-24T23:30:03.000Z"}],
            "requiredOps": ["collect clip"]}
    base.update(extra)
    return base


def run(journeys, events):
    return checker.check(events, {"journeys": journeys})


def test_matched_claim_verifies():
    result = run([journey()], [event("2026-11-24T23:30:02.500Z", "POST", "/v1/intake/items", 201)])
    assert result["verified"] and result["journeys"][0]["verdict"] == "passed"


def test_wrong_status_is_unmatched():
    result = run([journey()], [event("2026-11-24T23:30:02.500Z", "POST", "/v1/intake/items", 500)])
    assert not result["verified"] and result["journeys"][0]["unmatched"]


def test_event_outside_claim_window_is_unmatched():
    result = run([journey()], [event("2026-11-24T23:30:09.500Z", "POST", "/v1/intake/items", 201)])
    assert not result["verified"]


def test_one_event_cannot_match_two_claims():
    claim = journey()["claims"][0]
    result = run([journey(claims=[claim, dict(claim)])],
                 [event("2026-11-24T23:30:02.500Z", "POST", "/v1/intake/items", 201)])
    assert not result["verified"]


def test_missing_required_operation_blocks_pass():
    result = run([journey(requiredOps=["collect clip", "readback"])],
                 [event("2026-11-24T23:30:02.500Z", "POST", "/v1/intake/items", 201)])
    assert not result["verified"]
    assert result["journeys"][0]["missing_required_operations"] == ["readback"]


def test_forbidden_hit_turns_pass_into_failed():
    rule = {"method": "POST", "path_regex": r"/v1/intake/items", "reason": "outage leg",
            "started_at": "2026-11-24T23:30:04.000Z", "finished_at": "2026-11-24T23:30:06.000Z"}
    events = [event("2026-11-24T23:30:02.500Z", "POST", "/v1/intake/items", 201),
              event("2026-11-24T23:30:05.000Z", "POST", "/v1/intake/items", 201)]
    result = run([journey(forbid=[rule])], events)
    assert result["journeys"][0]["verdict"] == "failed"
    assert len(result["journeys"][0]["forbidden_hits"]) == 1


def test_forbidden_rule_without_hit_keeps_pass():
    rule = {"method": "POST", "path_regex": r"/v1/intake/items", "reason": "outage leg",
            "started_at": "2026-11-24T23:30:05.000Z", "finished_at": "2026-11-24T23:30:06.000Z"}
    result = run([journey(forbid=[rule])], [event("2026-11-24T23:30:02.500Z", "POST", "/v1/intake/items", 201)])
    assert result["verified"] and result["journeys"][0]["verdict"] == "passed"


def test_forbid_status_filter():
    rule = {"method": "POST", "path_regex": r"/v1/intake/items", "status": 201, "reason": "no new item",
            "started_at": "2026-11-24T23:30:04.000Z", "finished_at": "2026-11-24T23:30:06.000Z"}
    events = [event("2026-11-24T23:30:02.500Z", "POST", "/v1/intake/items", 201),
              event("2026-11-24T23:30:05.000Z", "POST", "/v1/intake/items", 403)]
    assert run([journey(forbid=[rule])], events)["journeys"][0]["verdict"] == "passed"
    events.append(event("2026-11-24T23:30:05.500Z", "POST", "/v1/intake/items", 201))
    assert run([journey(forbid=[rule])], events)["journeys"][0]["verdict"] == "failed"


def test_forbid_window_has_no_slack():
    rule = {"method": "POST", "path_regex": r"/v1/intake/items", "reason": "negative leg",
            "started_at": "2026-11-24T23:30:04.000Z", "finished_at": "2026-11-24T23:30:05.000Z"}
    events = [event("2026-11-24T23:30:02.500Z", "POST", "/v1/intake/items", 201),
              event("2026-11-24T23:30:05.400Z", "POST", "/v1/intake/items", 201)]
    assert run([journey(forbid=[rule])], events)["journeys"][0]["verdict"] == "passed"


def test_blocked_journey_does_not_require_evidence():
    result = run([journey(), journey(id="b", status="blocked", claims=[])],
                 [event("2026-11-24T23:30:02.500Z", "POST", "/v1/intake/items", 201)])
    assert result["verified"]


def test_non_request_events_are_ignored():
    events = [{"ts": "2026-11-24T23:30:02.500Z", "action": "other", "method": "POST",
               "path": "/v1/intake/items", "status": 201}]
    assert not run([journey()], events)["verified"]


if __name__ == "__main__":
    tests = [value for name, value in sorted(globals().items()) if name.startswith("test_")]
    for test in tests:
        test()
    print(f"{len(tests)} tests passed")
    sys.exit(0)
