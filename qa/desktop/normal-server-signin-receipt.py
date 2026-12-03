#!/usr/bin/env python3
"""Verify a visible signed Desktop sign-in using disposable fixture evidence."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import secrets
import time
from urllib.parse import urlsplit
from uuid import UUID


def read(path):
    try:
        value = json.loads(path.read_text())
        return value if isinstance(value, dict) else None
    except (OSError, ValueError):
        return None


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n")


def fingerprint(value):
    return hashlib.sha256(str(value).encode()).hexdigest()


def matching(profile, origin):
    path = profile / "profiles.json"
    store = read(path)
    if store is None:
        return ([], None) if not path.exists() else (None, None)
    entries = store.get("profiles")
    if not isinstance(entries, list) or not all(isinstance(row, dict) for row in entries):
        return None, None
    return [row for row in entries if row.get("serverOrigin") == origin], store.get("activeProfileId")


def record(profile, origin):
    candidates, active_id = matching(profile, origin)
    if candidates is None or len(candidates) != 1:
        return None
    entry = candidates[0]
    install = entry.get("installationId")
    profile_id = entry.get("id")
    try:
        if not isinstance(install, str) or str(UUID(install)) != install.lower():
            return None
    except ValueError:
        return None
    if not isinstance(profile_id, str) or not profile_id or active_id != profile_id:
        return None
    if entry.get("cockpitPath") != f"/cockpit/i/{install}/":
        return None
    return {"installationSha256": fingerprint(install), "profileIdSha256": fingerprint(profile_id)}


def verify(profile, origin, state, proof, armed):
    if not state or state.get("profilePathSha256") != fingerprint(profile.resolve()) or state.get("origin") != origin:
        return "baseline_missing_or_different_fixture"
    if state.get("baselineMatchingProfiles") != 0:
        return "preflow_profile_baseline_not_clean"
    installation = record(profile, origin)
    if not installation or installation != state.get("callbackRecord"):
        return "new_callback_record_missing_or_changed_after_relaunch"
    if not proof or proof.get("status") != "verified" or proof.get("httpStatus") != 200:
        return "fresh_authenticated_workspace_readback_missing"
    if any(proof.get(key) != state.get(key) for key in ("challenge", "origin", "profilePathSha256")):
        return "readback_belongs_to_different_fixture"
    if any(proof.get(key) != value for key, value in installation.items()):
        return "readback_belongs_to_different_installation"
    read_at = proof.get("observedAtNs")
    relaunch = state.get("relaunchAtNs")
    callback = state.get("callbackAtNs")
    baseline = state.get("baselineAtNs")
    if any(type(stamp) is not int for stamp in (read_at, relaunch, callback, baseline)) or not baseline < callback < relaunch < read_at <= time.time_ns():
        return "readback_not_fresh_after_relaunch"
    if not re.fullmatch(r"[a-f0-9]{64}", str(proof.get("workspaceSha256", ""))):
        return "workspace_identity_missing"
    if (not armed or armed.get("status") != "armed" or proof.get("suite") != "fixture_bound_desktop_workspace_readback"
            or not armed.get("nonce") or proof.get("nonceSha256") != fingerprint(armed["nonce"])
            or not all(armed.get(key) == proof.get(key) for key in ("origin", "profilePathSha256", *installation))
            or armed.get("signinChallenge") != state.get("challenge")
            or type(armed.get("armedAtNs")) is not int or not relaunch < armed["armedAtNs"] < read_at):
        return "readback_does_not_match_relaunch_challenge"
    if proof.get("workspaceSha256") != state.get("expectedWorkspaceSha256"):
        return "unexpected_workspace_identity"
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", type=Path)
    parser.add_argument("origin")
    parser.add_argument("output", type=Path)
    parser.add_argument("--state", required=True, type=Path)
    parser.add_argument("--phase", choices=("baseline", "callback", "relaunch", "verify"), default="verify")
    parser.add_argument("--visible", type=Path)
    parser.add_argument("--authenticated-readback", type=Path)
    parser.add_argument("--expected-workspace", type=Path)
    parser.add_argument("--readback-challenge", type=Path)
    args = parser.parse_args()
    origin = urlsplit(args.origin)
    if origin.scheme != "http" or origin.hostname not in ("127.0.0.1", "localhost") or origin.netloc != f"{origin.hostname}:{origin.port}" or not origin.port or origin.path or origin.query or origin.fragment:
        parser.error("expected a disposable loopback origin (127.0.0.1 or localhost) with explicit port")
    identity = {"origin": args.origin, "profilePathSha256": fingerprint(args.profile.resolve())}
    state = read(args.state)
    if args.phase == "baseline":
        if args.state.exists():
            parser.error("refusing to reuse sign-in evidence state")
        candidates, _ = matching(args.profile, args.origin)
        expected = args.expected_workspace
        workspace = expected.read_text().strip() if expected and expected.is_file() else None
        save(args.state, {**identity, "expectedWorkspaceSha256": workspace, "baselineMatchingProfiles": None if candidates is None else len(candidates),
                          "baselineAtNs": time.time_ns(), "challenge": secrets.token_hex(32)})
        return
    if args.phase == "callback":
        visible = read(args.visible) if args.visible else None
        if (state and all(state.get(k) == v for k, v in identity.items()) and state.get("baselineMatchingProfiles") == 0
                and "callbackAtNs" not in state and visible and visible.get("callbackForged") is False
                and visible.get("status") == "observed_pending_relaunch"
                and visible.get("step") == "profile-observed-after-visible-idp-and-desktop-authorization"):
            installation = record(args.profile, args.origin)
            if installation:
                save(args.state, {**state, "callbackRecord": installation, "callbackAtNs": time.time_ns()})
        return
    if args.phase == "relaunch":
        if state and all(state.get(k) == v for k, v in identity.items()) and "callbackAtNs" in state and "relaunchAtNs" not in state:
            save(args.state, {**state, "relaunchAtNs": time.time_ns()})
        return
    proof = read(args.authenticated_readback) if args.authenticated_readback else None
    armed = read(args.readback_challenge) if args.readback_challenge else None
    reason = verify(args.profile, args.origin, state, proof, armed)
    receipt = {
        "schema_version": 2,
        "journey": "desktop-normal-server-sign-in",
        "status": "inconclusive" if reason else "passed",
        "reason": reason,
        "profilePathRedacted": True,
        "preflowMatchingProfileCount": state.get("baselineMatchingProfiles") if state else None,
        "callbackRecordObserved": bool(state and state.get("callbackRecord")),
        "sameInstallationAfterRelaunch": bool(state and state.get("callbackRecord") and record(args.profile, args.origin) == state["callbackRecord"]),
        "authenticatedWorkspaceReadbackVerified": reason is None,
        "sessionCookieRead": False,
        "profileWasWritten": False,
    }
    save(args.output, receipt)


if __name__ == "__main__":
    main()
