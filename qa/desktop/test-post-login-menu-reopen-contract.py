#!/usr/bin/env python3
"""Remote-Linux regression for fail-closed post-login menu journey admission."""
import json
import hashlib
import runpy
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
swift = (ROOT / "qa/desktop/post-login-menu-reopen.swift").read_text()
wrapper = (ROOT / "qa/desktop/post-login-menu-reopen.sh").read_text()
assert 'menuBarItems.count == 1' in swift
assert 'openCommands.count == 1' in swift
assert 'emit(signedCockpitVisible ? "inconclusive" : "failed"' in swift
assert swift.index('guard armWorkspaceReadback()') < swift.index('AXUIElementPerformAction(command')
assert 'verified_normal_signin_unavailable' in wrapper
eligible = runpy.run_path(str(ROOT / "qa/desktop/post-login-menu-verdict.py"))["fresh_match"]
base = dict(status="verified", profilePathSha256="profile-path", profileIdSha256="profile",
            installationSha256="installation", origin="loopback", workspaceSha256="workspace",
            actorSha256="actor", challenge="signin", nonceSha256="old", observedAtNs=100)
challenge = {**base, "status": "armed", "nonce": "new", "armedAtNs": 200, "signinChallenge": "signin"}
fresh = {**base, "nonceSha256": hashlib.sha256(b"new").hexdigest(), "observedAtNs": 300, "httpStatus": 200}
assert eligible(base, challenge, fresh)
for overrides in (
    {"profileIdSha256": "stale"},
    {"installationSha256": "other-installation"},
    {"workspaceSha256": "other-workspace"},
    {"actorSha256": "other-actor"},
    {"observedAtNs": 199},
    {"nonceSha256": "old"},
):
    assert not eligible(base, challenge, {**fresh, **overrides}), overrides
assert not eligible(base, challenge, None)
print(json.dumps({"status": "passed", "cases": [
    "native_menu_action_arms_before_open",
    "matching_fresh_server_readback",
    "stale_or_mismatched_workspace_receipt_is_blocked",
]}))
