#!/usr/bin/env python3
"""Finalize a native menu probe only with its own fresh workspace receipt."""

import hashlib
import json
from pathlib import Path
import sys


def fresh_match(initial, challenge, proof):
    if not initial or not challenge or not proof:
        return False
    fields = ("origin", "profilePathSha256", "profileIdSha256", "installationSha256")
    nonce = challenge.get("nonce")
    armed = challenge.get("armedAtNs")
    observed = proof.get("observedAtNs")
    prior = initial.get("observedAtNs")
    return (
        initial.get("status") == proof.get("status") == "verified"
        and challenge.get("status") == "armed"
        and proof.get("httpStatus") == 200
        and all(initial.get(f) and initial[f] == challenge.get(f) == proof.get(f) for f in fields)
        and all(initial.get(f) and initial[f] == proof.get(f) for f in ("workspaceSha256", "actorSha256"))
        and initial.get("challenge") == challenge.get("signinChallenge") == proof.get("challenge")
        and isinstance(nonce, str)
        and proof.get("nonceSha256") == hashlib.sha256(nonce.encode()).hexdigest()
        and proof.get("nonceSha256") != initial.get("nonceSha256")
        and all(type(stamp) is int for stamp in (prior, armed, observed))
        and prior < armed < observed
    )


def read(path):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def main():
    out, initial, challenge, fresh = map(Path, sys.argv[1:])
    data = read(out)
    case = data["cases"][0]
    actual = case["actual"]
    if case["status"] == "inconclusive" and actual.get("openSubKitMenuItemPressed") is True:
        verified = fresh_match(read(initial), read(challenge), read(fresh))
        actual["freshIndependentServerReadbackVerified"] = verified
        if verified:
            case["status"] = "passed"
            case["evidence"].append("post-login-menu-workspace-readback.json")
        else:
            actual["reason"] = "fresh_workspace_readback_missing_stale_or_mismatched"
        out.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n")
    return int(case["status"] == "failed")


if __name__ == "__main__":
    raise SystemExit(main())
