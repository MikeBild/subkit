#!/usr/bin/env python3
"""bug #1589: desktop-nightly v14.15.0 (receipt 50387445022-1) reported 7 journeys `blocked` with
“Desktop is already running” / “Desktop process outside this phase is running”, each directly after a
journey that passed, and two needs_browser journeys failed at the browser hand-off.

- run_journey checked for a leftover Desktop process once and blocked at once, so a previous
  journey's Desktop process that was still exiting blocked the next journey (teardown race);
- the default-browser setup (prepare_signin_browser, #1566) ran only for signin_fixture journeys,
  never for needs_browser journeys, and the native helper it needs was only started for them.
"""
import dataclasses
import json
import os
import subprocess
import sys
import tempfile
import unittest
import urllib.request
from contextlib import ExitStack
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import journeys  # noqa: E402
import receiver as receiver_module  # noqa: E402
import run  # noqa: E402
import signin_fixture  # noqa: E402

TWO_PHASES = journeys.Journey(
    id="qa-teardown-wait", title="teardown wait", persona="QA", action="launch twice", expected="both phases run",
    basis=[], phases=[[journeys.attach()], [journeys.attach()]],
    check=lambda ctx: [journeys.ok("readback", True, None)])
COMPLETED = {"status": "completed", "steps": [], "captures": {}}


def pids_after(*answers):
    """`running` answers in order; the last answer repeats."""
    calls = []

    def running(_executable):
        calls.append(len(calls))
        return list(answers[min(len(calls) - 1, len(answers) - 1)])
    running.calls = calls
    return running


class Harness:
    def execute(self, journey, running, transcript=COMPLETED, prepare=None, bound=1.0, stop=None, clock=None):
        with tempfile.TemporaryDirectory() as folder, ExitStack() as stack:
            app = Path(folder) / "SubKit.app"
            (app / "Contents/MacOS").mkdir(parents=True)

            self.driver_calls = []

            def command(args, **kwargs):
                if args[0] == "driver":
                    self.driver_calls.append({"at": run.time.time(), "timeout": kwargs.get("timeout")})
                    Path(args[3]).write_text(json.dumps(transcript))
                return SimpleNamespace(returncode=0, stdout=b"", stderr=b"")
            processes = [Mock(pid=200 + i) for i in range(len(journey.phases))]
            for process in processes:
                process.poll.return_value = None
            if clock:
                stack.enter_context(patch.object(run, "time", clock))
            stack.enter_context(patch.object(run, "running", side_effect=running))
            stack.enter_context(patch.object(run, "EXIT_WAIT_SECONDS", bound, create=True))
            stack.enter_context(patch.object(run, "EXIT_POLL_SECONDS", 0.01, create=True))
            stack.enter_context(patch.object(run, "downscale"))
            stack.enter_context(patch.object(run, "LogWindow"))
            stack.enter_context(patch.object(run.LogWindow.return_value, "collect", return_value=[]))
            stack.enter_context(patch.object(run.subprocess, "run", side_effect=command))
            stack.enter_context(patch.object(run.subprocess, "Popen", side_effect=processes))
            stop = stack.enter_context(patch.object(run, "stop", side_effect=stop or (lambda *a, **k: False)))
            kill = stack.enter_context(patch.object(run.os, "kill"))
            if prepare:
                stack.enter_context(patch.object(run, "prepare_signin_browser", side_effect=prepare))
            result = run.run_journey(journey, app, "SubKit", Path("driver"), Path(folder), "14.15.0", "localhost")
            kill.assert_not_called()
            self.stopped = [c.args[0] for c in stop.call_args_list]
            self.processes = processes
            return result


class TeardownRaceTest(unittest.TestCase):
    def test_bug_1589_previous_desktop_still_exiting_does_not_block_the_next_journey(self):
        running = pids_after([101], [101], [])
        result = Harness().execute(TWO_PHASES, running)
        self.assertEqual(result["status"], "passed", result.get("reason"))
        self.assertEqual(len(result["phases"]), 2)
        wait = result["exit_waits"][0]
        self.assertEqual(wait["boundary"], "preflight")
        self.assertEqual(wait["pids"], [101])
        self.assertEqual(wait["remaining"], [])
        self.assertGreater(wait["waited_seconds"], 0)
        self.assertEqual(wait["bound_seconds"], 1.0)

    def test_bug_1589_desktop_outliving_the_bound_still_blocks_and_names_the_pid(self):
        result = Harness().execute(TWO_PHASES, pids_after([101]), bound=0.1)
        self.assertEqual(result["status"], "blocked")
        self.assertEqual(result["reason"], "Desktop is already running; close it before retrying")
        self.assertEqual(result["existing_pids"], [101])
        wait = result["exit_waits"][0]
        self.assertEqual(wait["remaining"], [101])
        self.assertGreaterEqual(wait["waited_seconds"], 0.1)

    def test_bug_1589_previous_phase_still_exiting_does_not_block_the_next_phase(self):
        # preflight, phase 0: none; phase 1: the phase-0 process is still exiting for two polls.
        running = pids_after([], [], [200], [200], [])
        harness = Harness()
        result = harness.execute(TWO_PHASES, running)
        self.assertEqual(result["status"], "passed", result.get("reason"))
        self.assertEqual(len(result["phases"]), 2)
        phase_wait = next(w for w in result["exit_waits"] if w["boundary"] == "phase-1")
        self.assertEqual(phase_wait["pids"], [200])
        self.assertEqual(phase_wait["remaining"], [])

    def test_bug_1589_a_phase_process_outliving_the_bound_still_blocks(self):
        result = Harness().execute(TWO_PHASES, pids_after([], [], [200]), bound=0.1)
        self.assertEqual(result["status"], "blocked")
        self.assertEqual(result["reason"], "Desktop process outside this phase is running; close it before retrying")
        self.assertEqual(len(result["phases"]), 1)

    def test_bug_1589_teardown_waits_for_the_desktop_to_exit_and_records_it(self):
        # Every launch check is clean; after the last owned process is stopped it is still exiting for two polls.
        state = {"stopped": 0, "polls": 0}

        def stopping(_process, *args, **kwargs):
            state["stopped"] += 1
            return False

        def running(_executable):
            if state["stopped"] < len(TWO_PHASES.phases) or state["polls"] >= 2:
                return []
            state["polls"] += 1
            return [201]
        result = Harness().execute(TWO_PHASES, running, stop=stopping)
        teardown = result["teardown"]
        self.assertEqual(teardown["remaining_pids"], [])
        self.assertEqual(teardown["exit_wait"]["pids"], [201])
        self.assertGreater(teardown["exit_wait"]["waited_seconds"], 0)

    def test_bug_1589_the_wait_never_signals_a_foreign_process(self):
        with patch.object(run.os, "kill") as kill, patch.object(run.os, "killpg") as killpg:
            record = run.wait_for_exit("SubKit", 0.05, probe=lambda _e: [999], poll=0.01)
        kill.assert_not_called()
        killpg.assert_not_called()
        self.assertEqual(record["remaining"], [999])

    def test_wait_without_leftovers_returns_at_once(self):
        record = run.wait_for_exit("SubKit", 30, probe=lambda _e: [], poll=0.01)
        self.assertEqual(record, {"pids": [], "remaining": [], "waited_seconds": 0.0, "bound_seconds": 30})


class Clock:
    """A simulated clock for run.time: sleeping advances it, nothing else does."""

    def __init__(self, now=1000.0):
        self.now = now

    def time(self):
        return self.now

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


class DriverDeadlineTest(unittest.TestCase):
    def test_bug_1589_a_phase_wait_never_lets_the_driver_run_past_the_journey_deadline(self):
        # Journey timeout 29 s from 1000; after the clean preflight the previous Desktop (PID 200) exits at 1019.
        clock = Clock(1000.0)
        journey = dataclasses.replace(TWO_PHASES, timeout=29)
        calls = []

        def running(_executable):
            calls.append(clock.now)
            return [] if len(calls) == 1 or clock.now >= 1019 else [200]
        harness = Harness()
        result = harness.execute(journey, running, bound=20.0, clock=clock)
        waits = [w for w in result.get("exit_waits", []) if w["boundary"].startswith("phase-")]
        self.assertTrue(waits and waits[0]["waited_seconds"] >= 18, result.get("exit_waits"))
        self.assertTrue(harness.driver_calls, result.get("reason"))
        for call in harness.driver_calls:
            self.assertLessEqual(call["at"] + call["timeout"], 1029,
                                 f"driver may run until {call['at'] + call['timeout']} past the deadline 1029")


class HostedUpdateDeadlineTest(unittest.TestCase):
    """bug #1589 (acceptance round 2): on the hosted update path main() caps the hard deadline at the
    journey timeout before predecessor discovery; preflight must still get a bounded wait from it."""

    def main(self, running):
        import update_source
        clock = Clock(1000.0)
        case = update_source.CASE
        journey = journeys.by_id()[case]
        with tempfile.TemporaryDirectory() as runtime, ExitStack() as stack:
            app = Path(runtime) / "Example.app" / "Contents"
            (app / "MacOS").mkdir(parents=True)
            (app / "Info.plist").write_bytes(run.plistlib.dumps(
                {"CFBundleShortVersionString": "14.15.0", "CFBundleExecutable": "Example"}))
            env = {"QA_RUNTIME": runtime, "QA_VERSION": "14.15.0", "QA_SKIP_JOURNEYS": "{}", "QA_RELEASE": "{}",
                   "QA_EXECUTION_HOST": "github-actions-journeys", "RUNNER_ENVIRONMENT": "github-hosted",
                   "RUNNER_OS": "macOS"}
            deadlines = []

            def prepare(deadline):
                deadlines.append(deadline)
                clock.sleep(40)  # predecessor discovery and verification take time of their own
                return {"tag": "v14.14.0", "version": "14.14.0"}
            installs = []

            def install(_target, deadline, _previous):
                installs.append({"at": clock.now, "deadline": deadline})
                raise TimeoutError("stop after preflight")
            stack.enter_context(patch.dict(os.environ, env, clear=True))
            stack.enter_context(patch.object(sys, "argv", ["run.py", "--only", case]))
            stack.enter_context(patch.object(run, "time", clock))
            stack.enter_context(patch.object(run, "select", return_value=[case]))
            stack.enter_context(patch.object(run.subprocess, "run",
                                             return_value=SimpleNamespace(stdout="{}", returncode=0)))
            stack.enter_context(patch.object(run, "lan_address", return_value=""))
            stack.enter_context(patch.object(run, "spec_result"))
            stack.enter_context(patch.object(run, "downscale"))
            stack.enter_context(patch.object(update_source, "prepare", side_effect=prepare))
            stack.enter_context(patch.object(run, "install_previous_release", side_effect=install))
            stack.enter_context(patch.object(run, "running", side_effect=running))
            kill = stack.enter_context(patch.object(run.os, "kill"))
            run.main()
            kill.assert_not_called()
            receipt = json.loads((Path(runtime) / "evidence/nightly" / case / "result.json").read_text())
        return receipt, journey, deadlines[0], installs

    def test_bug_1589_hosted_update_waits_for_an_exiting_desktop_before_its_preflight(self):
        receipt, journey, deadline, installs = self.main(pids_after([711], [711], []))
        self.assertNotEqual(receipt.get("reason"), "Desktop is already running; close it before retrying", receipt)
        wait = receipt["exit_waits"][0]
        self.assertEqual(wait["boundary"], "preflight")
        self.assertEqual(wait["pids"], [711])
        self.assertEqual(wait["remaining"], [])
        self.assertGreater(wait["bound_seconds"], 0)
        self.assertEqual(len(installs), 1, "the journey went on past preflight")
        # The predecessor deadline still bounds the journey, and a minimum journey time stays after the wait.
        self.assertEqual(installs[0]["deadline"], deadline)
        self.assertLessEqual(installs[0]["at"] + run.MIN_JOURNEY_SECONDS, deadline)
        self.assertEqual(deadline, 1000.0 + journey.timeout)

    def test_bug_1589_hosted_update_still_blocks_a_desktop_that_outlives_the_bound(self):
        receipt, _journey, deadline, installs = self.main(pids_after([711]))
        self.assertEqual(receipt["status"], "blocked")
        self.assertEqual(receipt["reason"], "Desktop is already running; close it before retrying")
        self.assertEqual(receipt["existing_pids"], [711])
        wait = receipt["exit_waits"][0]
        self.assertEqual(wait["remaining"], [711])
        self.assertEqual(wait["bound_seconds"], run.EXIT_WAIT_SECONDS)
        self.assertGreaterEqual(wait["waited_seconds"], run.EXIT_WAIT_SECONDS)
        self.assertEqual(installs, [])


VAULT = "desktop-vault-sign-in-totp-values-never-reach-model"


class PrivateVaultReceiptTest(unittest.TestCase):
    def vault(self, execute):
        journey = journeys.by_id()[VAULT]
        self.assertTrue(journey.vault_plan)
        with tempfile.TemporaryDirectory() as runtime, \
                patch.dict(os.environ, {"QA_RUNTIME": runtime}), ExitStack() as stack:
            out = Path(runtime) / "nightly"
            out.mkdir()
            app = Path(runtime) / "SubKit.app"
            (app / "Contents/MacOS").mkdir(parents=True)
            execute(stack)
            safe = run.run_private_vault(journey, app, "SubKit", Path("driver"), out, "14.15.0", "localhost", None)
            published = json.loads((out / VAULT / "result.json").read_text())
            return safe, published

    def test_bug_1589_a_persistent_desktop_publishes_a_complete_blocked_vault_receipt(self):
        def execute(stack):
            stack.enter_context(patch.object(run, "running", return_value=[101]))
            stack.enter_context(patch.object(run, "EXIT_WAIT_SECONDS", 0.05))
            stack.enter_context(patch.object(run, "EXIT_POLL_SECONDS", 0.01))
            stack.enter_context(patch.object(run.os, "kill"))
        safe, published = self.vault(execute)
        self.assertEqual(published, safe)
        self.assertEqual(published["status"], "blocked")
        self.assertEqual(published["reason"], "Desktop is already running; close it before retrying")
        self.assertEqual(published["existing_pids"], [101])
        self.assertEqual(published["exit_waits"][0]["boundary"], "preflight")
        self.assertEqual(published["exit_waits"][0]["remaining"], [101])
        for key in ("id", "title", "started", "finished", "seconds", "persona", "action", "expected",
                    "basis", "assertions", "phases"):
            self.assertIn(key, published)
        # Like every blocked receipt it carries no diagnosis, so the ledger lists no harness gap for it.
        self.assertNotIn("diagnosis", published)

    def test_bug_1589_the_vault_receipt_keeps_the_exit_waits(self):
        waits = [{"boundary": "preflight", "pids": [101], "remaining": [], "waited_seconds": 0.5, "bound_seconds": 20.0},
                 {"boundary": "phase-1", "pids": [200], "remaining": [], "waited_seconds": 0.3, "bound_seconds": 20.0}]
        teardown = {"profile_removed": True, "remaining_pids": [], "folder_removed": True,
                    "exit_wait": {"pids": [], "remaining": [], "waited_seconds": 0.0, "bound_seconds": 20.0}}
        native = {"id": VAULT, "title": "t", "started": "s", "finished": "f", "seconds": 1.0, "status": "passed",
                  "reason": None, "persona": "p", "action": "a", "expected": "e", "basis": [], "assertions": [],
                  "teardown": teardown, "phases": [], "exit_waits": waits, "diagnosis": {"fault": "none"},
                  "app_log": ["private native log"], "signin": {"secret": "never published"}}

        def execute(stack):
            stack.enter_context(patch.object(run, "run_journey", return_value=native))
        safe, published = self.vault(execute)
        self.assertEqual(published["exit_waits"], waits)
        self.assertEqual(published["teardown"]["exit_wait"], teardown["exit_wait"])
        self.assertNotIn("app_log", published)
        self.assertNotIn("signin", published)


class DefaultBrowserTest(unittest.TestCase):
    def test_bug_1589_every_needs_browser_journey_gets_the_default_browser_setup(self):
        journey = journeys.by_id()["desktop-invitation-join-opens-browser-and-waits"]
        self.assertTrue(journey.needs_browser)
        self.assertFalse(journey.signin_fixture)
        calls = []

        def prepare(work, origin, owned, requests=None):
            calls.append({"origin": origin, "requests": requests})
            return {"status": "ready", "bundle": "com.google.Chrome"}
        failed = {"status": "assertion_failed", "steps": [], "captures": {},
                  "failed_step": {"index": 8, "op": "wait_text"}}
        result = Harness().execute(journey, pids_after([]), transcript=failed, prepare=prepare)
        self.assertEqual(len(calls), 1)
        self.assertRegex(calls[0]["origin"], r"^http://localhost:\d+$")
        self.assertIsNotNone(calls[0]["requests"], "the probe must read the receiver journal, not the Engine log")
        self.assertEqual(result["signin_browser"]["status"], "ready")
        self.assertEqual(result["status"], "failed")

    def test_bug_1589_a_needs_browser_journey_without_a_default_browser_is_not_a_product_verdict(self):
        journey = journeys.by_id()["desktop-signin-cancel-creates-no-profile"]
        result = Harness().execute(journey, pids_after([]), prepare=lambda *a, **k: {
            "status": "inconclusive", "reason": "default browser helper unavailable"})
        self.assertEqual(result["status"], "inconclusive")
        self.assertIn("default browser helper unavailable", result["reason"])
        self.assertEqual(result["phases"], [])

    def test_journeys_without_a_browser_skip_the_setup(self):
        prepare = Mock()
        Harness().execute(TWO_PHASES, pids_after([]), prepare=prepare)
        prepare.assert_not_called()

    def test_bug_1589_the_native_helper_is_started_for_needs_browser_journeys(self):
        journey = journeys.by_id()["desktop-invitation-join-opens-browser-and-waits"]
        self.assertTrue(signin_fixture.needed([journey], {}))
        self.assertFalse(signin_fixture.needed([TWO_PHASES], {}))
        given = {key: "set" for key in signin_fixture.KEYS}
        self.assertFalse(signin_fixture.needed([journey], given))

    def test_bug_1589_the_readiness_probe_reads_the_receiver_journal(self):
        with tempfile.TemporaryDirectory() as folder:
            work = Path(folder)
            journal = work / "receiver-journal.jsonl"
            server = receiver_module.serve("fixture", journal, work / "receiver-port", "127.0.0.1", {})
            import threading
            threading.Thread(target=server.serve_forever, daemon=True).start()
            origin = f"http://localhost:{server.server_address[1]}"

            def browser(args, **kwargs):
                # curl (direct control) and `open` (the default browser) both reach the receiver.
                try:
                    urllib.request.urlopen(args[-1], timeout=5)
                except OSError:
                    pass
                return subprocess.CompletedProcess(args, 0, stdout="404", stderr="")
            try:
                with patch.object(run.subprocess, "run", side_effect=browser), \
                     patch.object(run, "engine_log_size", side_effect=AssertionError("engine log read")):
                    record = run.browser_readiness_probe(work, origin, "com.apple.Safari", [],
                                                         requests=run.journal_requests(journal))
            finally:
                server.shutdown()
                server.server_close()
        self.assertEqual(record["status"], "ready", record.get("reason"))
        self.assertTrue(record["fixtureRequestObserved"])


if __name__ == "__main__":
    unittest.main()
