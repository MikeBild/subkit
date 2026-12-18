#!/usr/bin/env python3
"""bug #13: journey desktop-update-keeps-server-sign-in ended `inconclusive` with the reason
“browser sign-in: no result” in nightly 45905520524 (v13.1.2).

Offline reproduction from the committed artifacts of that run (fixtures/ is a copy of
result.json's sign-in block and fixture-engine-requests.jsonl):
- the sign-in driver wrote a `step`, never a `reason`, so the journey reason hid the real step;
- the Engine log shows the session lost after the IdP callback (desktop-login/confirm redirected
  back to the login chooser), which the reason must name;
- the sign-in ran in Safari, which drops the fixture's Secure session cookie on http://localhost;
- the driver's failure artifacts were recorded but not committed with the run.
"""
import json
import sys
import tempfile
import unittest
import unittest.mock
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import diagnosis  # noqa: E402
import ledger  # noqa: E402
import run  # noqa: E402

FIXTURE = HERE / "fixtures/hosted-nightly-desktop-v13.1.2-45905520524"


def committed():
    result = json.loads((FIXTURE / "result.json").read_text())
    requests = [json.loads(line) for line in (FIXTURE / "fixture-engine-requests.jsonl").read_text().splitlines() if line]
    return result, requests


class SigninReasonTest(unittest.TestCase):
    def test_bug_13_reason_carries_the_driver_step_and_the_lost_session(self):
        result, requests = committed()
        self.assertEqual(result["reason"], "browser sign-in: no result")  # what the nightly reported
        reason = diagnosis.signin_reason(result["signin"], requests)
        self.assertIn("desktop-authorization-form-unavailable", reason)
        self.assertIn("session cookie not kept by browser com.apple.Safari", reason)
        self.assertNotIn("no result", reason)

    def test_session_loss_is_read_from_the_engine_log(self):
        _, requests = committed()
        self.assertTrue(diagnosis.session_lost_after_callback(requests))
        served = requests + [{"method": "GET", "path": "/v1/identity/desktop-login/confirm", "status": 200}]
        self.assertFalse(diagnosis.session_lost_after_callback(served))
        before_callback = [r for r in requests if r["path"] != "/v1/identity/login/callback"]
        self.assertFalse(diagnosis.session_lost_after_callback(before_callback))
        self.assertFalse(diagnosis.session_lost_after_callback([]))

    def test_reason_without_session_loss_and_without_step(self):
        self.assertEqual(diagnosis.signin_reason({"status": "inconclusive", "step": "browser-oidc-entry-unavailable"}, []),
                         "browser sign-in: browser-oidc-entry-unavailable")
        self.assertEqual(diagnosis.signin_reason({"status": "inconclusive", "reason": "browser sign-in driver timed out"}, []),
                         "browser sign-in: browser sign-in driver timed out")
        self.assertEqual(diagnosis.signin_reason({}, []), "browser sign-in: no result")


class SigninBrowserTest(unittest.TestCase):
    def test_bug_13_sign_in_prefers_chrome_over_safari(self):
        installed = {"com.apple.Safari", "com.google.Chrome", "org.chromium.Chromium"}
        self.assertEqual(run.choose_signin_browser(installed),
                         {"bundle": "com.google.Chrome", "fallback": False})

    def test_chromium_then_safari_as_explicit_fallback(self):
        self.assertEqual(run.choose_signin_browser({"com.apple.Safari", "org.chromium.Chromium"}),
                         {"bundle": "org.chromium.Chromium", "fallback": False})
        self.assertEqual(run.choose_signin_browser({"com.apple.Safari"}),
                         {"bundle": "com.apple.Safari", "fallback": True,
                          "fallback_reason": "neither Google Chrome nor Chromium is installed"})


class CommittedArtifactsTest(unittest.TestCase):
    def test_bug_13_signin_failure_artifacts_are_committed(self):
        names = ("browser-signin.json", "normal-signin-failure-ax.json", "normal-signin-failure-window.png",
                 "normal-signin-stage-trace.json", "signin-browser.json", "browser-preflight.json")
        with tempfile.TemporaryDirectory() as tmp:
            source, target = Path(tmp, "source"), Path(tmp, "target")
            source.mkdir()
            target.mkdir()
            for name in names + ("result.json", "console.log", "profile.bin"):
                (source / name).write_text("x")
            ledger.copy_journey_files(source, target, detailed=False)
            copied = {p.name for p in target.iterdir()}
        self.assertTrue(set(names) <= copied, sorted(set(names) - copied))
        self.assertNotIn("profile.bin", copied)


class PrepareSigninBrowserTest(unittest.TestCase):
    def test_bug_13_missing_default_browser_helper_is_a_named_harness_reason(self):
        with tempfile.TemporaryDirectory() as tmp, \
                unittest.mock.patch.dict(run.os.environ, {}, clear=False), \
                unittest.mock.patch.object(run, "installed_browsers", return_value={"com.apple.Safari"}):
            run.os.environ.pop("QA_SIGNIN_DRIVER", None)
            record = run.prepare_signin_browser(Path(tmp), "http://localhost:1234", [])
            written = json.loads(Path(tmp, "signin-browser.json").read_text())
        self.assertEqual(record, written)
        self.assertEqual(record["status"], "inconclusive")
        self.assertTrue(record["reason"].startswith("default browser helper unavailable"))
        self.assertEqual(record["bundle"], "com.apple.Safari")
        self.assertTrue(record["fallback"])
        self.assertNotIn("no result", record["reason"])

    def test_fixture_request_reader_keeps_json_rows_after_plain_log_lines(self):
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.dict(
                run.os.environ, {"QA_SIGNIN_ENGINE_LOG": str(Path(tmp, "engine.log"))}, clear=False):
            log = Path(tmp, "engine.log")
            log.write_text("launcher note\n" + json.dumps({"action": "request.completed", "method": "GET",
                           "path": "/qa-browser-control-test", "status": 404}) + "\nplain text\n")
            self.assertEqual(run.engine_requests_since(0), [{"method": "GET", "path": "/qa-browser-control-test", "status": 404}])


if __name__ == "__main__":
    unittest.main()
