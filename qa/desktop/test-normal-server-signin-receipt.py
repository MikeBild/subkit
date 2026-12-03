#!/usr/bin/env python3
"""Exercise the normal sign-in evidence gate without a native app."""

import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

VERIFIER = Path(__file__).with_name("normal-server-signin-receipt.py")
ORIGIN = "http://127.0.0.1:3000"
INSTALL = "3dda89de-e88f-4abd-a3b3-92abe19c83d1"
WORKSPACE = "a" * 64


class SigninReceipt(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.profile = self.root / "profile"
        self.profile.mkdir()
        self.visible = self.root / "visible.json"
        self.proof = self.root / "readback.json"
        self.armed = self.root / "armed.json"
        self.state = self.root / "state.json"
        self.receipt = self.root / "receipt.json"
        self.expected = self.root / "workspace"
        self.expected.write_text(WORKSPACE)

    def run_phase(self, phase):
        subprocess.run([sys.executable, VERIFIER, self.profile, ORIGIN, self.receipt,
                        "--state", self.state, "--visible", self.visible,
                        "--authenticated-readback", self.proof, "--expected-workspace", self.expected,
                        "--readback-challenge", self.armed, "--phase", phase], check=True)

    def write_profile(self, installation=INSTALL):
        (self.profile / "profiles.json").write_text(json.dumps({
            "activeProfileId": "disposable", "profiles": [{
                "id": "disposable", "serverOrigin": ORIGIN, "installationId": installation,
                "cockpitPath": f"/cockpit/i/{installation}/",
            }]}))

    def submit_proof(self, **overrides):
        state = json.loads(self.state.read_text())
        proof = {key: state[key] for key in ("origin", "challenge", "profilePathSha256")}
        proof.update(state.get("callbackRecord", {}))
        proof.update(suite="fixture_bound_desktop_workspace_readback",
                     nonceSha256=hashlib.sha256(b"fixture-nonce").hexdigest(), status="verified", httpStatus=200, workspaceSha256=WORKSPACE,
                     observedAtNs=time.time_ns())
        proof.update(overrides)
        self.proof.write_text(json.dumps(proof))

    def verdict(self):
        self.run_phase("verify")
        return json.loads(self.receipt.read_text())

    def callback_and_relaunch(self):
        self.visible.write_text(json.dumps({
            "status": "observed_pending_relaunch", "callbackForged": False,
            "step": "profile-observed-after-visible-idp-and-desktop-authorization",
        }))
        self.run_phase("callback")
        self.run_phase("relaunch")
        state = json.loads(self.state.read_text())
        self.armed.write_text(json.dumps({
            "status": "armed", "nonce": "fixture-nonce", "armedAtNs": time.time_ns(),
            "signinChallenge": state["challenge"], "origin": ORIGIN, "profilePathSha256": state["profilePathSha256"],
            **state.get("callbackRecord", {}),
        }))

    def test_preseeded_matching_active_profile_cannot_pass(self):
        self.write_profile()
        self.run_phase("baseline")
        self.callback_and_relaunch()
        self.submit_proof()
        self.assertEqual(self.verdict()["reason"], "preflow_profile_baseline_not_clean")

    def test_fresh_readback_must_match_relaunched_installation_and_workspace(self):
        self.run_phase("baseline")
        self.write_profile()
        self.callback_and_relaunch()
        self.assertEqual(self.verdict()["reason"], "fresh_authenticated_workspace_readback_missing")
        cases = [
            ({"challenge": "stale"}, "readback_belongs_to_different_fixture"),
            ({"observedAtNs": 1}, "readback_not_fresh_after_relaunch"),
            ({"installationSha256": "b" * 64}, "readback_belongs_to_different_installation"),
            ({"nonceSha256": "c" * 64}, "readback_does_not_match_relaunch_challenge"),
            ({"workspaceSha256": "b" * 64}, "unexpected_workspace_identity"),
        ]
        for overrides, reason in cases:
            with self.subTest(reason=reason):
                self.submit_proof(**overrides)
                self.assertEqual(self.verdict()["reason"], reason)
        self.submit_proof()
        self.assertEqual(self.verdict()["status"], "passed")
        self.write_profile("3dda89de-e88f-4abd-a3b3-92abe19c83d2")
        self.assertEqual(self.verdict()["reason"], "new_callback_record_missing_or_changed_after_relaunch")


if __name__ == "__main__":
    if sys.argv[1:] == ["--preflight"]:
        unittest.main(argv=sys.argv[:1], testRunner=unittest.TextTestRunner(stream=sys.stdout))
    else:
        unittest.main()
