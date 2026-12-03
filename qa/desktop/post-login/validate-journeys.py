#!/usr/bin/env python3
"""Validate the prepared post-login native journey contract without invoking a UI."""
import json
from pathlib import Path
import sys

manifest = Path(sys.argv[1] if len(sys.argv) > 1 else "qa/desktop/post-login/journeys.v1.json")
document = json.loads(manifest.read_text())
if document.get("execution_state") != "prepared_not_executed":
    raise SystemExit("prepared journey manifest must never report an execution result")
journeys = document.get("journeys")
if not isinstance(journeys, list) or len(journeys) < 2:
    raise SystemExit("expected at least two independent post-login journeys")
required = {"id", "persona", "goal", "prerequisites", "actions", "expected",
            "side_effect_oracle", "evidence", "cleanup", "source_contract"}
seen = set()
for journey in journeys:
    if not isinstance(journey, dict) or required - journey.keys():
        raise SystemExit("journey is missing required contract fields")
    identifier = journey["id"]
    if not isinstance(identifier, str) or not identifier.startswith("desktop-") or identifier in seen:
        raise SystemExit("journey IDs must be unique Desktop IDs")
    seen.add(identifier)
    if not journey["prerequisites"] or not journey["actions"] or not journey["evidence"]:
        raise SystemExit(f"{identifier} has an empty acceptance contract")
    oracle = journey["side_effect_oracle"]
    if not isinstance(oracle, dict) or not oracle.get("requirements"):
        raise SystemExit(f"{identifier} lacks an independent side-effect oracle")

receipt = {
    "status": "prepared_not_executed",
    "manifest": str(manifest),
    "case_ids": sorted(seen),
    "admission": "requires signed macOS execution plus every declared oracle",
}
print(json.dumps(receipt, sort_keys=True))
