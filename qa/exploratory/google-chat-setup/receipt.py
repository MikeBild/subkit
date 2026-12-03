"""Emit one release-bound case from observed connector and provider receipts."""
import json
import sys
from pathlib import Path

CASE_ID = "google-chat-diagnose-disabled-api-and-retest-same-connector"
ACTION_URL = "https://console.cloud.google.com/apis/library/chat.googleapis.com"
EVIDENCE = "google-chat-probe.json"


def receiver_read(entry, expected_status):
    return all(entry.get(k) == v for k, v in {
        "method": "GET", "path": "/v1/spaces", "authenticated": True, "status": expected_status,
    }.items())


def receipt(report, tag):
    if report.get("release") != tag or report.get("goal") != CASE_ID:
        raise ValueError("Google Chat receipt identity does not match the signed run")
    observations = {step["stage"]: step for step in report["steps"]}
    disabled = observations.get("test-disabled-api", {})
    recovered = observations.get("enable-synthetic-service-and-recheck", {})
    failure = disabled.get("response", {})
    success = recovered.get("response", {})
    failure_body = failure.get("data") or {}
    success_body = success.get("data") or {}
    first = disabled.get("fixture") or {}
    final = recovered.get("fixture") or {}
    first_calls = first.get("journal", [])
    final_calls = final.get("journal", [])
    guidance = (
        failure.get("status") == 200 and failure_body.get("ok") is False
        and failure_body.get("status") == 403 and failure_body.get("error_code") == "remote_api_disabled"
        and failure_body.get("provider_action_url") == ACTION_URL
        and first.get("enabled") is False and len(first_calls) == 1 and receiver_read(first_calls[0], 403)
    )
    readback = (
        success.get("status") == 200 and success_body.get("ok") is True
        and success_body.get("status") == 200 and not success_body.get("error_code")
        and bool(disabled.get("path")) and disabled["path"] == recovered.get("path")
        and final.get("enabled") is True and len(final_calls) == 2 and final_calls[:1] == first_calls
        and receiver_read(final_calls[1], 200) and bool(final.get("spaces"))
        and final_calls[1]["response"].get("spaces") == final["spaces"]
    )

    def step(id_, action, expected, actual, observed, matches):
        return {
            "id": id_, "action": action, "expected": expected, "actual": actual,
            "status": "passed" if matches else "failed" if observed else "inconclusive",
            "evidence": EVIDENCE,
        }

    steps = [
        step("disabled-api-guidance", "Test the saved connector against the disabled fixture.",
             "An authenticated 403 is classified as a disabled Chat API with its enablement URL.",
             {"connector_probe": failure, "receiver_requests": first_calls}, disabled, guidance),
        step("same-connector-recovery", "Enable the fixture and test the same saved connector again.",
             "The probe succeeds and the independently recorded authenticated 200 returns the fixture room.",
             {"connector_probe": success, "receiver_requests": final_calls, "spaces": final.get("spaces")},
             recovered, readback),
    ]
    status = "failed" if any(item["status"] == "failed" for item in steps) else "inconclusive"
    if guidance and readback and report.get("result") == "passed":
        status = "passed"
    return {"release": tag, "cases": [{
        "id": CASE_ID, "title": "Diagnose a disabled Google Chat API and retest the same connector",
        "status": status, "steps": steps,
    }]}


if __name__ == "__main__":
    result = receipt(json.loads(Path(sys.argv[1]).read_text()), sys.argv[2])
    print(json.dumps(result, indent=2))
