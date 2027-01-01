#!/usr/bin/env python3
"""bug #1791: "Restart now" lets the updater relaunch the app under a new process ID. The runner only knew the
processes it launched itself, so that app blocked the update journey, survived its teardown and blocked every later
Desktop journey (journeys runs 52388701550 and 52925856324).

The tests run the real runner against a simulated process table: `pgrep`, `ps`, the native driver, process launches
and signals all act on it, so every assertion is about which process was left, ended or never touched.
"""
import dataclasses
import json
import os
import plistlib
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import ExitStack, contextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import desktop_process  # noqa: E402
import journeys  # noqa: E402
import run  # noqa: E402
import update_source  # noqa: E402

OLD, NEW = "14.20.0", "14.20.1"
FOREIGN = "/Applications/SubKit.app/Contents/MacOS/SubKit"
ALREADY_RUNNING = "Desktop is already running; close it before retrying"
OUTSIDE_PHASE = "Desktop process outside this phase is running; close it before retrying"
REAL_SLEEP = time.sleep


def simple(journey_id, phases=1):
    return journeys.Journey(id=journey_id, title=journey_id, persona="QA", action="launch", expected="it runs", basis=[],
                            phases=[[journeys.attach()] for _ in range(phases)],
                            check=lambda ctx: [journeys.ok("readback", True, None)])


class Mac:
    """The process table of one simulated Mac, with everything the runner uses to read or change it."""

    def __init__(self, folder):
        self.runtime = Path(folder).resolve()
        self.table, self.signals, self.launched, self.driven = {}, [], [], []
        self.ignores_quit, self.stuck = set(), set()
        self.on_signal = self.on_driver = lambda *_: None
        self.next_pid = 200
        self.app = self.bundle(self.runtime / "SubKit.app", NEW)

    def bundle(self, app, version):
        (app / "Contents/MacOS").mkdir(parents=True, exist_ok=True)
        (app / "Contents/Info.plist").write_bytes(plistlib.dumps(
            {"CFBundleShortVersionString": version, "CFBundleExecutable": "SubKit"}))
        return app

    def add(self, pid, path, args="", started=None):
        self.table[pid] = SimpleNamespace(path=str(path), args=f"{path} {args}".strip(),
                                          started=time.time() if started is None else started)

    def command(self, args, **kwargs):
        args = [str(a) for a in args]
        out = lambda text, code=0: subprocess.CompletedProcess(  # noqa: E731
            args, code, text if kwargs.get("text") else text.encode(), "" if kwargs.get("text") else b"")
        if args[0] == "pgrep":
            return out("".join(f"{pid}\n" for pid in self.table), 0 if self.table else 1)
        if args[0] == "ps":
            process = self.table.get(int(args[args.index("-p") + 1]))
            if not process:
                return out("", 1)
            columns = {"lstart=": time.strftime("%a %b %e %H:%M:%S %Y", time.gmtime(process.started)),
                       "comm=": process.path, "args=": process.args}
            return out(" ".join(columns[a] for a in args if a in columns) + "\n")
        if args[0].endswith("driver") and len(args) > 4:
            pid, folder = int(args[1]), Path(args[4])
            self.driven.append((folder.name, pid, pid in self.table))
            transcript = {"pid": pid, "status": "completed", "steps": [], "captures": {}}
            transcript.update(self.on_driver(folder.name, pid) or {})
            Path(args[3]).write_text(json.dumps(transcript))
        return out("{}" if kwargs.get("text") else "")

    def popen(self, args, **_kwargs):
        pid, self.next_pid = self.next_pid, self.next_pid + 1
        self.add(pid, args[0], " ".join(args[1:]))
        self.launched.append(pid)

        def wait(timeout=None):
            if pid in self.table:
                raise subprocess.TimeoutExpired("SubKit", timeout)
        return SimpleNamespace(pid=pid, wait=wait, poll=lambda: None if pid in self.table else 0)

    def kill(self, pid, sig):
        if pid not in self.table:
            raise ProcessLookupError(pid)
        self.signals.append((pid, sig))
        if pid not in self.stuck and not (sig == signal.SIGTERM and pid in self.ignores_quit):
            del self.table[pid]
        self.on_signal(pid, sig)

    def signalled(self):
        return {pid for pid, _ in self.signals}

    @contextmanager
    def simulated(self):
        with ExitStack() as stack:
            env = {"QA_RUNTIME": str(self.runtime), "QA_VERSION": NEW, "QA_SKIP_JOURNEYS": "{}",
                   "QA_UPDATE_FROM_RELEASE": json.dumps({"version": OLD}), "HOME": str(self.runtime)}
            stack.enter_context(patch.dict(os.environ, env, clear=True))
            for name, value in (("EXIT_WAIT_SECONDS", 0.2), ("EXIT_POLL_SECONDS", 0.01),
                                ("QUIT_SECONDS", 0.05), ("KILL_SECONDS", 0.05)):
                stack.enter_context(patch.object(run, name, value, create=True))
            stack.enter_context(patch.object(time, "sleep", lambda seconds: REAL_SLEEP(min(seconds, 0.01))))
            stack.enter_context(patch.object(subprocess, "run", side_effect=self.command))
            stack.enter_context(patch.object(subprocess, "Popen", side_effect=self.popen))
            stack.enter_context(patch.object(os, "kill", side_effect=self.kill))
            stack.enter_context(patch.object(os, "killpg", side_effect=self.kill))
            stack.enter_context(patch.object(run, "downscale"))
            stack.enter_context(patch.object(run, "lan_address", return_value=""))
            log = stack.enter_context(patch.object(run, "LogWindow"))
            log.return_value.collect.return_value = [{"event": "update.available"}, {"event": "update.prompt"}]
            stack.enter_context(patch.object(run, "install_previous_release", side_effect=self.install))
            yield stack

    def install(self, target, _deadline=None, _previous=None):
        return self.bundle(target / "SubKit.app", OLD), OLD

    def suite(self, *selected, between=None):
        """Run main() over the journeys; returns their receipts and the summary."""
        with self.simulated() as stack:
            stack.enter_context(patch.object(run.catalog, "by_id", return_value={j.id: j for j in selected}))
            stack.enter_context(patch.object(sys, "argv", ["run.py"]))
            stack.enter_context(patch.object(run, "spec_result",
                                             side_effect=lambda result: between and between(result["id"])))
            run.main()
        out = self.runtime / "evidence/nightly"
        receipts = [json.loads((out / j.id / "result.json").read_text()) for j in selected]
        return receipts, json.loads((out / "summary-all.json").read_text())


class MacTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.mac = Mac(folder.name)


class UpdateRestartTest(MacTest):
    """The real update journey: its phase 0 ends with "Restart now", its criteria are the catalog's."""

    def update(self, restart, status="completed"):
        mac = self.mac
        journey = journeys.by_id()[update_source.CASE]
        profile = mac.runtime / "out" / journey.id / "profile"
        app = mac.runtime / "update-journey/SubKit.app"

        def driver(phase, pid):
            if phase == "phase-0":
                (profile / "profiles.json").write_text('{"settings": {"quietHours": {"enabled": true}}}')
                (profile / "local-allowances.json").write_text('{"personal_enabled": true}')
                mac.table.pop(pid)  # "Restart now": the app quits, the updater replaces the bundle ...
                mac.bundle(app, NEW)
                restart(app / "Contents/MacOS/SubKit", f"--user-data-dir={profile}")  # ... and starts it again
                return {"status": status}
            return {"captures": {"new_version_shown": pid in mac.table}}
        mac.on_driver = driver
        with mac.simulated():
            return run.run_journey(journey, mac.app, "SubKit", Path("driver"), mac.runtime / "out", NEW, "localhost")

    def test_bug_1791_the_restarted_app_is_taken_over_read_back_and_quit(self):
        result = self.update(lambda path, profile: self.mac.add(300, path, profile))
        self.assertEqual(result["status"], "passed", result["reason"])
        self.assertEqual(len(result["phases"]), 2)
        self.assertEqual(self.mac.driven[-1], ("phase-1", 300, True), "phase 1 reads the app the updater started")
        self.assertEqual(len(self.mac.launched), 1, "no second app is launched next to the restarted one")
        restart = result["update"]["restart"]
        self.assertEqual((restart["pid"], restart["version"], restart["codesign_ok"], restart["journey_profile"]),
                         (300, NEW, True, True))
        self.assertEqual(self.mac.signals, [(300, signal.SIGTERM)], "a normal quit is enough")
        self.assertEqual(result["teardown"]["remaining_pids"], [])

    def test_bug_1791_a_restart_on_another_profile_is_quit_and_the_journey_profile_is_launched(self):
        result = self.update(lambda path, _profile: self.mac.add(300, path))
        self.assertEqual(result["status"], "passed", result["reason"])
        self.assertFalse(result["update"]["restart"]["journey_profile"])
        self.assertEqual(self.mac.signals[0], (300, signal.SIGTERM))
        self.assertEqual(self.mac.driven[-1], ("phase-1", self.mac.launched[-1], True))
        self.assertEqual(len(self.mac.launched), 2)
        self.assertEqual(self.mac.table, {})

    def test_an_update_without_a_restart_still_launches_the_updated_app(self):
        result = self.update(lambda _path, _profile: None)
        self.assertEqual(result["status"], "passed", result["reason"])
        self.assertEqual(len(self.mac.launched), 2)

    def test_bug_1791_a_failed_update_journey_ends_the_restarted_app(self):
        result = self.update(lambda path, profile: self.mac.add(300, path, profile), status="step_failed")
        self.assertNotEqual(result["status"], "passed")
        self.assertEqual(self.mac.table, {})
        self.assertEqual(result["teardown"]["remaining_pids"], [])
        self.assertEqual([row["pid"] for row in result["teardown"]["ended"]], [300])

    def test_bug_1791_a_restarted_app_that_ignores_the_quit_is_ended_by_its_process_id(self):
        self.mac.ignores_quit.add(300)
        result = self.update(lambda path, profile: self.mac.add(300, path, profile))
        self.assertEqual(result["status"], "passed", result["reason"])
        self.assertEqual(self.mac.signals, [(300, signal.SIGTERM), (300, signal.SIGKILL)])
        self.assertEqual(self.mac.table, {})

    def test_bug_1791_a_reused_process_id_is_never_ended(self):
        def reuse(pid, _sig):
            if pid == 300:
                self.mac.add(300, FOREIGN)
        self.mac.on_signal = reuse
        result = self.update(lambda path, profile: self.mac.add(300, path, profile))
        self.assertEqual(self.mac.signals, [(300, signal.SIGTERM)], "the foreign app got the same process ID")
        self.assertEqual(result["teardown"]["remaining_pids"], [300])

    def test_bug_1791_a_foreign_desktop_next_to_the_restart_stays_untouched_and_blocks(self):
        def restart(path, profile):
            self.mac.add(300, path, profile)
            self.mac.add(900, FOREIGN)
        result = self.update(restart)
        self.assertEqual((result["status"], result["reason"]), ("blocked", OUTSIDE_PHASE))
        self.assertNotIn(900, self.mac.signalled())
        self.assertEqual(list(self.mac.table), [900], "only the journey's own app is ended")
        self.assertEqual(result["teardown"]["remaining_pids"], [900])

    def test_bug_1791_the_same_bundle_path_with_an_earlier_start_is_foreign(self):
        result = self.update(lambda path, _profile: self.mac.add(900, path, started=time.time() - 3600))
        self.assertEqual((result["status"], result["reason"]), ("blocked", OUTSIDE_PHASE))
        self.assertEqual(self.mac.signals, [])


class LeftoverTest(MacTest):
    """main(): what one journey leaves behind must not block the next, unless it belongs to somebody else."""

    def test_bug_1791_the_runner_ends_its_own_leftover_names_the_journey_and_goes_on(self):
        self.mac.stuck.add(200)

        def between(journey_id):
            if journey_id == "qa-first":
                self.assertIn(200, self.mac.table, "the first journey could not end its app")
                self.mac.stuck.clear()
        (first, second, third), summary = self.mac.suite(simple("qa-first"), simple("qa-second"), simple("qa-third"),
                                                         between=between)
        self.assertEqual(first["teardown"]["remaining_pids"], [200])
        self.assertEqual([second["status"], third["status"]], ["passed", "passed"], second["reason"])
        self.assertEqual([(row["pid"], row["journey"]) for row in second["leftovers_ended"]], [(200, "qa-first")])
        self.assertNotIn("leftovers_ended", third)
        rows = {row["id"]: row for row in summary["journeys"]}
        self.assertEqual(rows["qa-second"]["leftovers_ended"], second["leftovers_ended"])

    def test_bug_1791_a_restart_after_the_teardown_is_ended_before_the_next_journey(self):
        update = journeys.by_id()[update_source.CASE]
        self.mac.on_driver = lambda *_: {"status": "step_failed"} if len(self.mac.driven) == 1 else None

        def between(journey_id):
            if journey_id == update.id:
                self.mac.add(300, self.mac.runtime / "update-journey/SubKit.app/Contents/MacOS/SubKit")
        (_, second), _summary = self.mac.suite(update, simple("qa-second"), between=between)
        self.assertEqual(second["status"], "passed", second["reason"])
        self.assertEqual([(row["pid"], row["journey"]) for row in second["leftovers_ended"]], [(300, update.id)])
        self.assertEqual(self.mac.table, {})

    def test_bug_1791_two_update_journeys_share_a_bundle_path_and_the_later_one_is_named(self):
        first = journeys.by_id()[update_source.CASE]
        second = dataclasses.replace(first, id="qa-second-update")
        self.mac.stuck.add(300)
        self.mac.on_driver = lambda *_: {"status": "step_failed"}

        def between(journey_id):
            if journey_id == second.id:
                self.mac.add(300, self.mac.runtime / "update-journey/SubKit.app/Contents/MacOS/SubKit")
        (_, _, third), _summary = self.mac.suite(first, second, simple("qa-third"), between=between)
        self.assertEqual([(row["pid"], row["journey"], row["ended"]) for row in third["leftovers_ended"]],
                         [(300, second.id, "still running")])
        self.assertEqual((third["status"], third["reason"]), ("blocked", ALREADY_RUNNING))

    def test_bug_1791_a_foreign_desktop_is_never_ended_and_still_blocks(self):
        def between(journey_id):
            if journey_id == "qa-first":
                self.mac.add(900, FOREIGN)
        (first, *later), _summary = self.mac.suite(simple("qa-first"), simple("qa-second"), simple("qa-third"),
                                                   between=between)
        self.assertEqual(first["status"], "passed", first["reason"])
        for result in later:
            self.assertEqual((result["status"], result["reason"]), ("blocked", ALREADY_RUNNING))
            self.assertEqual(result["existing_pids"], [900])
            self.assertNotIn("leftovers_ended", result)
        self.assertNotIn(900, self.mac.signalled())

    def test_bug_1791_a_failing_cleanup_step_still_ends_the_app(self):
        @contextmanager
        def fixture(_work):
            yield {}
            raise RuntimeError("fixture cleanup failed")
        first = simple("qa-first")
        first.receiver = {"mode": "local-connectors"}
        # The driver run raises, so only the teardown can end the launched app.
        self.mac.on_driver = lambda *_: (_ for _ in ()).throw(OSError("driver")) if len(self.mac.driven) == 1 else None
        with self.mac.simulated(), patch.object(run.local_connectors, "serve", fixture):
            with self.assertRaisesRegex(RuntimeError, "fixture cleanup failed"):
                run.run_journey(first, self.mac.app, "SubKit", Path("driver"), self.mac.runtime / "out", NEW, "localhost")
        self.assertEqual(self.mac.table, {})


class IdentityTest(unittest.TestCase):
    def test_the_start_time_of_a_real_process_does_not_depend_on_the_time_zone(self):
        process = subprocess.Popen(["sleep", "30"])
        try:
            with patch.dict(os.environ, {"TZ": "America/New_York", "LC_ALL": "de_DE.UTF-8"}):
                identity = desktop_process.identify(process.pid)
        finally:
            process.kill()
            process.wait()
        self.assertEqual(identity.pid, process.pid)
        self.assertAlmostEqual(identity.started, time.time(), delta=10)
        self.assertIsNone(desktop_process.identify(process.pid), "a process that ended has no identity")

    def test_the_path_keeps_its_spaces_and_an_unreadable_row_has_no_identity(self):
        row = "Fri Jan  1 08:00:00 2027 /Users/qa/My Apps/SubKit.app/Contents/MacOS/SubKit"
        self.assertEqual(desktop_process.parse_identity(7, row), desktop_process.Identity(
            7, "/Users/qa/My Apps/SubKit.app/Contents/MacOS/SubKit", 1798790400))
        self.assertIsNone(desktop_process.parse_identity(7, "(SubKit)"))


class VaultReceiptTest(MacTest):
    def test_bug_1791_the_private_vault_receipt_names_the_ended_leftover(self):
        journey = journeys.by_id()["desktop-vault-sign-in-totp-values-never-reach-model"]
        ended = [{"journey": "qa-first", "pid": 200, "started": "2026-12-31T08:00:00Z", "ended": "quit"}]
        native = {**{key: None for key in ("id", "title", "started", "finished", "seconds", "status", "reason", "persona",
                                           "action", "expected", "basis", "assertions", "phases")}, "leftovers_ended": ended}
        with patch.dict(os.environ, {"QA_RUNTIME": str(self.mac.runtime)}), \
                patch.object(run, "run_journey", return_value=native):
            safe = run.run_private_vault(journey, self.mac.app, "SubKit", Path("driver"), self.mac.runtime, NEW, "", None)
        self.assertEqual(safe["leftovers_ended"], ended)


if __name__ == "__main__":
    unittest.main()
