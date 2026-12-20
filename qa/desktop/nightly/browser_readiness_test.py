#!/usr/bin/env python3
"""bug #1611: hosted macOS runs (50511434928, 50511870063, 50544867684, 50545225788) ended the first
browser journey inconclusive with "default browser readiness launch unavailable: Command
['/usr/bin/open', ...] returned non-zero exit status 1" right after the default http(s) handler
switched from Safari to Chrome; later browser journeys in the same run mostly got through.

- browser_readiness_probe slept a fixed 2 s after prelaunching Chrome instead of waiting for the
  CDP endpoint the sign-in driver attaches to;
- it called `/usr/bin/open` exactly once with `check=True` and stderr discarded, so the first open
  after the handler change (LaunchServices not yet settled) ended the probe with only "exit status 1".
"""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import run  # noqa: E402

ORIGIN = "http://localhost:54321"
LSOPEN_ERROR = "LSOpenURLsWithRole() failed with error -600 for the URL {url}."


class Fixture:
    """A fake fixture request log plus fake curl and `/usr/bin/open`.

    `open_exits` are the exit codes of successive `open` calls; the last one repeats.
    A successful `open` makes the "browser" request the URL; curl always reaches the fixture.
    """

    def __init__(self, open_exits=(0,), events=None):
        self.rows: list[dict] = []
        self.open_exits = list(open_exits)
        self.opens: list[list[str]] = []
        self.events = events if events is not None else []

    def requests(self):
        return (lambda: len(self.rows), lambda offset: self.rows[offset:])

    def run(self, args, **kwargs):
        url = args[-1]
        path = url[len(ORIGIN):]
        if args[0] == "/usr/bin/curl":
            self.rows.append({"method": "GET", "path": path})
            return subprocess.CompletedProcess(args, 0, stdout="404", stderr="")
        if args[0] == "/usr/bin/open":
            self.events.append("open")
            self.opens.append(list(args))
            code = self.open_exits[min(len(self.opens) - 1, len(self.open_exits) - 1)]
            if kwargs.get("check") and code:
                raise subprocess.CalledProcessError(code, args)
            if code == 0:
                self.rows.append({"method": "GET", "path": path})
                return subprocess.CompletedProcess(args, 0, stdout="", stderr="")
            return subprocess.CompletedProcess(args, code, stdout="", stderr=LSOPEN_ERROR.format(url=url))
        raise AssertionError(f"unexpected command {args}")


class BrowserReadinessTest(unittest.TestCase):
    def probe(self, fixture, bundle="com.apple.Safari", owned=None, extra=()):
        with tempfile.TemporaryDirectory() as folder, \
             patch.dict(os.environ, RUNNER_TEMP=folder), \
             patch.object(run.subprocess, "run", side_effect=fixture.run), \
             patch.object(run.time, "sleep") as sleep:
            for item in extra:
                item.start()
            try:
                record = run.browser_readiness_probe(Path(folder), ORIGIN, bundle,
                                                     owned if owned is not None else [],
                                                     requests=fixture.requests())
            finally:
                for item in reversed(extra):
                    item.stop()
            written = (Path(folder) / "browser-preflight.json").read_text()
        return record, sleep, written

    def test_bug_1611_the_first_open_after_the_handler_change_is_retried(self):
        fixture = Fixture(open_exits=(1, 0))
        record, sleep, _ = self.probe(fixture)
        self.assertEqual(record["status"], "ready", record.get("reason"))
        self.assertTrue(record["fixtureRequestObserved"])
        self.assertEqual(len(fixture.opens), 2)
        self.assertEqual([attempt["exit"] for attempt in record["openAttempts"]], [1, 0])
        self.assertTrue(sleep.called, "the retry waits before the next open")

    def test_bug_1611_open_keeps_the_default_handler_path(self):
        fixture = Fixture(open_exits=(1, 0))
        self.probe(fixture, bundle="com.google.Chrome", extra=self.chrome(polls=[None]))
        for args in fixture.opens:
            self.assertEqual(args[:-1], ["/usr/bin/open"], "Desktop hands sign-in to the default handler, so must the probe")

    def test_bug_1611_an_open_that_keeps_failing_stays_inconclusive_with_its_stderr(self):
        fixture = Fixture(open_exits=(1,))
        record, _, written = self.probe(fixture)
        self.assertEqual(record["status"], "inconclusive")
        self.assertFalse(record["launchRequested"])
        self.assertGreater(len(fixture.opens), 1)
        self.assertLessEqual(len(fixture.opens), run.OPEN_ATTEMPTS)
        self.assertTrue(all(attempt["exit"] == 1 for attempt in record["openAttempts"]))
        self.assertIn("default browser readiness launch unavailable", record["reason"])
        self.assertIn("exited 1", record["reason"])
        self.assertIn("LSOpenURLsWithRole() failed with error -600", record["reason"])
        self.assertNotIn(ORIGIN, written, "the receipt redacts the local engine origin")
        self.assertNotIn("54321", written)

    @staticmethod
    def chrome(polls, versions=None):
        browser = Mock(pid=404)
        browser.poll.side_effect = list(polls) + [polls[-1]] * 1000
        answers = list(versions if versions is not None else [{"Browser": "Chrome/140", "webSocketDebuggerUrl": "ws://x"}])

        def version(endpoint):
            answer = answers.pop(0) if len(answers) > 1 else answers[0]
            if isinstance(answer, Exception):
                raise answer
            return answer
        return [patch.object(Path, "is_file", return_value=True),
                patch.object(run.subprocess, "Popen", return_value=browser),
                patch.object(run, "cdp_version", side_effect=version)]

    def test_bug_1611_chrome_is_opened_only_after_its_cdp_endpoint_answers(self):
        events = []
        fixture = Fixture(events=events)
        refused = ConnectionRefusedError("connection refused")
        extra = self.chrome(polls=[None], versions=[refused, refused,
                                                    {"Browser": "Chrome/140", "webSocketDebuggerUrl": "ws://x"}])
        owned = []
        record, _, _ = self.probe(fixture, bundle="com.google.Chrome", owned=owned, extra=extra)
        self.assertEqual(record["status"], "ready", record.get("reason"))
        self.assertTrue(record["cdp"]["ready"])
        self.assertEqual(record["cdp"]["attempts"], 3)
        self.assertEqual(len(owned), 1)

    def test_bug_1611_chrome_that_exits_before_cdp_answers_is_inconclusive(self):
        fixture = Fixture()
        extra = self.chrome(polls=[7], versions=[ConnectionRefusedError("connection refused")])
        owned = []
        record, _, _ = self.probe(fixture, bundle="com.google.Chrome", owned=owned, extra=extra)
        self.assertEqual(record["status"], "inconclusive")
        self.assertIn("exited", record["reason"])
        self.assertEqual(fixture.opens, [])
        self.assertEqual(len(owned), 1, "the prelaunched browser stays owned for teardown")

    def test_bug_1611_a_cdp_endpoint_that_never_answers_is_inconclusive(self):
        fixture = Fixture()
        clock = iter(range(0, 100000, 1))
        extra = self.chrome(polls=[None], versions=[ConnectionRefusedError("connection refused")])
        extra.append(patch.object(run.time, "time", side_effect=lambda: next(clock)))
        record, _, _ = self.probe(fixture, bundle="com.google.Chrome", extra=extra)
        self.assertEqual(record["status"], "inconclusive")
        self.assertIn("CDP endpoint", record["reason"])
        self.assertFalse(record["cdp"]["ready"])
        self.assertEqual(fixture.opens, [])

    def test_bug_1611_a_first_open_that_works_needs_no_retry(self):
        fixture = Fixture(open_exits=(0,))
        record, _, _ = self.probe(fixture)
        self.assertEqual(record["status"], "ready", record.get("reason"))
        self.assertEqual(len(fixture.opens), 1)
        self.assertEqual(record["openAttempts"], [{"exit": 0, "stderr": ""}])


if __name__ == "__main__":
    unittest.main()
