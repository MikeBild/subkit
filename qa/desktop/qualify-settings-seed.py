#!/usr/bin/env python3
"""Treat native seed evidence, rather than the driver exit alone, as the removal gate."""
import json
import re
import sys
from pathlib import Path


def qualify(runtime, onboarding_exit):
    evidence = runtime / "evidence"
    evidence.mkdir(parents=True, exist_ok=True)
    receipt_path = evidence / "local-profile-seed.json"
    try:
        receipt = json.loads(receipt_path.read_text())
    except (OSError, ValueError):
        receipt = None

    host = receipt.get("host") if isinstance(receipt, dict) else None
    address = re.fullmatch(r"127\.0\.0\.1:([1-9][0-9]{0,4})", host) if isinstance(host, str) else None
    passed = (
        onboarding_exit == 0
        and isinstance(receipt, dict)
        and receipt.get("status") == "passed"
        and address is not None
        and int(address[1]) <= 65535
        and (runtime / "local-profile-seed").is_dir()
    )
    if not passed:
        result = {
            "status": "blocked",
            "reason": "Onboarding did not produce a usable, validated local profile seed.",
            "onboarding_exit": onboarding_exit,
            "seed_receipt_present": receipt_path.is_file(),
            "seed_receipt_status": receipt.get("status") if isinstance(receipt, dict) else None,
            "removal": "skipped",
        }
        (evidence / "profile-removal-prerequisite.json").write_text(json.dumps(result, indent=2) + "\n")
        print(result["reason"], file=sys.stderr)
        return 3

    print(f"host={host}")
    return 0


if __name__ == "__main__":
    raise SystemExit(qualify(Path(sys.argv[1]), int(sys.argv[2])))
