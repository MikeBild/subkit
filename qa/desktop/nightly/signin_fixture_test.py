#!/usr/bin/env python3
"""bug #1566: Desktop journeys that need the bundled Engine sign-in fixture were always skipped,
because nothing in the repository started the fixture or exported QA_SIGNIN_ORIGIN,
QA_SIGNIN_IDP_ORIGIN, QA_SIGNIN_ENGINE_LOG and QA_SIGNIN_DRIVER to run.py.

The nightly runner now starts the fixture itself when a selected journey needs it, exports the
four values, and tears it down afterwards. A fixture that cannot start turns the affected
journeys into `blocked` with the concrete start error instead of `skipped`.

The macOS fixture cannot run on Linux, so these tests drive the start contract with a stand-in
fixture script that behaves like qa/desktop/bundled-server-oidc-fixture.sh: it writes
bundled-server-oidc/{engine-origin,idp-origin,logs/engine.log} and evidence/bundled-server-fixture.json
once ready, then keeps running until it is terminated.
"""
import os
import sys
import tempfile
import textwrap
import time
import unittest
import unittest.mock
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import journeys  # noqa: E402
import run  # noqa: E402
import signin_fixture  # noqa: E402

KEYS = ("QA_SIGNIN_ORIGIN", "QA_SIGNIN_IDP_ORIGIN", "QA_SIGNIN_ENGINE_LOG", "QA_SIGNIN_DRIVER")

READY_FIXTURE = textwrap.dedent("""\
    set -euo pipefail
    root="$QA_RUNTIME/bundled-server-oidc"
    mkdir "$root"; mkdir -p "$root/logs" "$QA_RUNTIME/evidence"
    echo "$QA_DESKTOP_APP|$QA_CLI|$QA_S3_BINARY|$QA_DESKTOP_RELEASE_VERIFIED|$QA_VERSION" > "$QA_RUNTIME/fixture-env"
    trap 'echo stopped > "$QA_RUNTIME/fixture-stopped"; exit 143' TERM
    : > "$root/logs/engine.log"
    printf 'http://localhost:4100\\n' > "$root/engine-origin"
    printf 'http://127.0.0.1:4101\\n' > "$root/idp-origin"
    echo '{"status":"runtime_oidc_configured"}' > "$QA_RUNTIME/evidence/bundled-server-fixture.json"
    echo "Prepared isolated server fixture for visible Desktop confirmation."
    while true; do sleep 0.1; done
    """)

FAILING_FIXTURE = textwrap.dedent("""\
    echo "Bundle has no local runtime resources." >&2
    exit 2
    """)

NEVER_READY_FIXTURE = textwrap.dedent("""\
    trap 'exit 143' TERM
    while true; do sleep 0.1; done
    """)


def signin_journey():
    return next(j for j in journeys.JOURNEYS if j.signin_fixture and not j.blocked and not j.update_from_previous
                and not j.http_readback and not j.engine_outage)


def plain_journey():
    return next(j for j in journeys.JOURNEYS if not j.signin_fixture)


class FixtureCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.runtime = Path(self.tmp.name, "runtime")
        self.app = self.runtime / "SubKit.app"
        self.app.mkdir(parents=True)
        self.env = unittest.mock.patch.dict(os.environ, {}, clear=False)
        self.env.start()
        self.addCleanup(self.env.stop)
        for key in KEYS:
            os.environ.pop(key, None)
        self.states = []
        self.addCleanup(lambda: [signin_fixture.stop(s) for s in self.states])

    def script(self, body: str) -> list[str]:
        path = Path(self.tmp.name, "fixture.sh")
        path.write_text(body)
        return ["bash", str(path)]

    def prepare(self, runtime, environ):
        return {"QA_CLI": "/bin/true", "QA_S3_BINARY": "/tmp/weed", "QA_SIGNIN_DRIVER": "/tmp/driver"}

    def start(self, body, timeout=20.0, prepare=None):
        state = signin_fixture.start(self.runtime, self.app, "14.13.0", timeout=timeout,
                                     command=self.script(body), prepare=prepare or self.prepare)
        self.states.append(state)
        return state


class StartFixtureTest(FixtureCase):
    def test_bug_1566_a_selected_signin_journey_starts_the_fixture_and_is_no_longer_skipped(self):
        journey = signin_journey()
        self.assertIn("did not start", run.skip_reason(journey, {}))  # the reported skip
        self.assertTrue(signin_fixture.needed([plain_journey(), journey], os.environ))

        state = self.start(READY_FIXTURE)

        self.assertEqual(state["status"], "ready", state.get("reason"))
        root = self.runtime / "bundled-server-oidc"
        self.assertEqual(state["env"], {"QA_SIGNIN_ORIGIN": "http://localhost:4100",
                                        "QA_SIGNIN_IDP_ORIGIN": "http://127.0.0.1:4101",
                                        "QA_SIGNIN_ENGINE_LOG": str(root / "logs/engine.log"),
                                        "QA_SIGNIN_DRIVER": "/tmp/driver"})
        handed = (self.runtime / "fixture-env").read_text().strip()
        self.assertEqual(handed, f"{self.app.resolve()}|/bin/true|/tmp/weed|true|14.13.0")
        os.environ.update(state["env"])
        self.assertIsNone(run.skip_reason(journey, {}))
        self.assertIsNone(run.signin_gate(journey, state))

        teardown = signin_fixture.stop(state)
        self.assertTrue(teardown["stopped"], teardown)
        self.assertEqual((self.runtime / "fixture-stopped").read_text().strip(), "stopped")

    def test_fixture_is_not_started_without_a_signin_journey_or_when_the_values_are_given(self):
        self.assertFalse(signin_fixture.needed([plain_journey()], os.environ))
        given = {key: "set" for key in KEYS}
        self.assertFalse(signin_fixture.needed([signin_journey()], given))
        blocked = next(j for j in journeys.JOURNEYS if j.signin_fixture and j.blocked) \
            if any(j.signin_fixture and j.blocked for j in journeys.JOURNEYS) else None
        if blocked:
            self.assertFalse(signin_fixture.needed([blocked], os.environ))

    def test_no_fixture_state_keeps_the_existing_skip(self):
        state = signin_fixture.not_started()
        self.assertIsNone(run.signin_gate(signin_journey(), state))
        self.assertEqual(signin_fixture.stop(state), {"stopped": True, "started": False})


class FixtureFailureTest(FixtureCase):
    def test_bug_1566_a_fixture_that_cannot_start_blocks_the_signin_journeys_with_the_error(self):
        state = self.start(FAILING_FIXTURE)

        self.assertEqual(state["status"], "failed")
        self.assertTrue(state["reason"].startswith("the bundled Engine sign-in fixture could not start: "), state)
        self.assertIn("Bundle has no local runtime resources.", state["reason"])
        self.assertIn("exit 2", state["reason"])
        gate = run.signin_gate(signin_journey(), state)
        self.assertEqual(gate, {"status": "blocked", "reason": state["reason"], "source": "signin_fixture"})
        receipt = run.blocked_receipt(signin_journey(), gate)
        self.assertEqual(receipt["status"], "blocked")
        self.assertNotIn("skipped", receipt["reason"])
        self.assertIsNone(run.signin_gate(plain_journey(), state))

    def test_a_preparation_error_is_the_blocked_reason(self):
        def broken(runtime, environ):
            raise signin_fixture.FixtureError("native sign-in driver: swiftc is unavailable on the hosted macOS runner.")

        state = self.start(READY_FIXTURE, prepare=broken)

        self.assertEqual(state["status"], "failed")
        self.assertEqual(state["reason"], "the bundled Engine sign-in fixture could not start: "
                                          "native sign-in driver: swiftc is unavailable on the hosted macOS runner.")
        self.assertFalse((self.runtime / "bundled-server-oidc").exists())

    def test_a_fixture_that_never_becomes_ready_is_stopped_and_blocks(self):
        started = time.monotonic()
        state = self.start(NEVER_READY_FIXTURE, timeout=1.0)

        self.assertLess(time.monotonic() - started, 15)
        self.assertEqual(state["status"], "failed")
        self.assertIn("not ready within 1 s", state["reason"])
        self.assertIsNone(state.get("process"))


class AppCopyTest(unittest.TestCase):
    def test_an_app_outside_the_runtime_is_copied_below_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            runtime, mount = Path(tmp, "runtime"), Path(tmp, "mount")
            (mount / "SubKit.app/Contents").mkdir(parents=True)
            runtime.mkdir()
            (runtime / "SubKit.app").symlink_to(mount / "SubKit.app", target_is_directory=True)
            copies = []

            def copy(source, target):
                copies.append((source, target))
                target.mkdir(parents=True)

            app = signin_fixture.fixture_app(runtime, runtime / "SubKit.app", copy=copy)
            self.assertEqual(app, runtime.resolve() / "signin-fixture-app/SubKit.app")
            self.assertEqual(copies, [((mount / "SubKit.app").resolve(), app)])
            inside = signin_fixture.fixture_app(runtime, app, copy=copy)
            self.assertEqual(inside, app)
            self.assertEqual(len(copies), 1)


if __name__ == "__main__":
    unittest.main()
