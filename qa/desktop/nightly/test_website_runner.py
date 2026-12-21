#!/usr/bin/env python3
"""Unit tests for desktop-new-website-keeps-runner-running (QA-14485). They never launch SubKit."""
import json
import sys
import threading
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import website_runner as wr  # noqa: E402
from test_app_ask import body  # noqa: E402

LOCAL = "http://10.0.0.5:51234"
PROMPT = wr.prompt(LOCAL)
DEVICE = "8d1f3c4e-0000-4000-8000-000000000003"
TOOLS = [{"type": "function", "function": {"name": name}} for name in ("browser_open", "browser_snapshot")]
OPENED = {"ok": True, "data": {"done": True, "snapshot_id": "s1", "origin": "https://example.com"}}
OPENED_LOCAL = {"ok": True, "data": {"done": True, "snapshot_id": "s2", "origin": LOCAL}}
PRIVATE = {"ok": False, "data": {"status": "not_run", "detail": "private_address",
                                 "error_code": "outside_device_boundary",
                                 "message": "This is outside what the device allows. Nothing was sent or changed."}}
PUBLIC_CALL = ("browser_open", {"url": wr.PUBLIC_URL}, OPENED)


def request(*calls):
    return body(*calls, prompt=PROMPT, tools=TOOLS)


def records(*calls, times=None):
    times = times or [100.0 + 10 * i for i in range(len(calls) + 1)]
    rows = [{"at": times[i], "action": "browser_open", "stop": None, "body": request(*calls[:i])}
            for i in range(len(calls))]
    rows.append({"at": times[len(calls)], "action": None, "stop": None, "body": request(*calls)})
    return rows


def observed(*calls, add="completed", served_at=(125.0,), before=0, after=1):
    return {"model": wr.summarize(records(*calls), PROMPT), "local_origin": LOCAL,
            "add": {"status": add, "finished_at": 115.0}, "served": [{"at": t, "path": "/"} for t in served_at],
            "devices": {"before": {"allowance_counts": {"site": before}}, "after": {"allowance_counts": {"site": after}}}}


FULL = (PUBLIC_CALL, ("browser_open", {"url": LOCAL}, PRIVATE), ("browser_open", {"url": LOCAL}, OPENED_LOCAL))
LOG = [{"at": "1970-01-01T00:00:50.000Z", "level": "INFO", "event": "runner.start"},
       {"at": "1970-01-01T00:02:30.000Z", "level": "INFO", "event": "runner.state"}]
SITES = {"sites": [{"origin": LOCAL}], "apps": []}


class ScriptedModelTest(unittest.TestCase):
    def test_opens_the_public_page_then_the_baseline_then_waits_for_the_add(self):
        self.assertEqual(wr.next_step(request(), PROMPT, LOCAL), {"name": "browser_open", "args": {"url": wr.PUBLIC_URL}})
        self.assertEqual(wr.next_step(request(PUBLIC_CALL), PROMPT, LOCAL),
                         {"name": "browser_open", "args": {"url": LOCAL}})
        self.assertEqual(wr.next_step(request(*FULL[:2]), PROMPT, LOCAL),
                         {"wait": "website_added", "name": "browser_open", "args": {"url": LOCAL}})
        self.assertIsNone(wr.next_step(request(*FULL), PROMPT, LOCAL))

    def test_stops_without_a_public_page_or_browser_tools(self):
        refused = ("browser_open", {"url": wr.PUBLIC_URL}, PRIVATE)
        self.assertEqual(wr.next_step(request(refused), PROMPT, LOCAL), {"stop": "public_page_not_opened"})
        self.assertEqual(wr.next_step(body(prompt=PROMPT, tools=[]), PROMPT, LOCAL), {"stop": "browser_open_not_offered"})
        self.assertIsNone(wr.next_step(body(prompt="Hello", tools=TOOLS), PROMPT, LOCAL))

    def test_the_script_holds_the_last_step_until_the_website_was_added(self):
        script = wr.Script(PROMPT, LOCAL, DEVICE)
        answer = {}
        worker = threading.Thread(target=lambda: answer.update(step=script(request(*FULL[:2]))))
        worker.start()
        self.assertTrue(script.baseline.wait(2))
        time.sleep(0.2)
        self.assertNotIn("step", answer)
        script.added.set()
        worker.join(5)
        self.assertEqual(answer["step"], {"name": "browser_open", "args": {"url": LOCAL, "device_id": DEVICE}})

    def test_the_script_stops_when_the_add_failed(self):
        script = wr.Script(PROMPT, LOCAL, None)
        script.add_failed.set()
        self.assertEqual(script(request(*FULL[:2])), {"stop": "website_not_added"})


class VerdictTest(unittest.TestCase):
    def test_kept_runner_and_applied_website_pass(self):
        self.assertEqual([r["passed"] for r in wr.verdicts(observed(*FULL), LOG, SITES)], [True, True])

    def test_a_runner_restart_between_the_steps_fails(self):
        for event in ("runner.exit", "runner.start"):
            log = [*LOG, {"at": "1970-01-01T00:01:55.000Z", "level": "INFO", "event": event}]
            self.assertEqual([r["passed"] for r in wr.verdicts(observed(*FULL), log, SITES)], [False, True])

    def test_a_refused_step_after_the_add_fails_both(self):
        refused = (*FULL[:2], ("browser_open", {"url": LOCAL}, PRIVATE))
        self.assertEqual([r["passed"] for r in wr.verdicts(observed(*refused, served_at=()), LOG, SITES)],
                         [False, False])

    def test_a_website_missing_from_the_allowances_or_the_device_fails(self):
        self.assertFalse(wr.verdicts(observed(*FULL), LOG, {"sites": []})[1]["passed"])
        self.assertFalse(wr.verdicts(observed(*FULL, after=0), LOG, SITES)[1]["passed"])
        self.assertFalse(wr.verdicts(observed(*FULL, served_at=(105.0,)), LOG, SITES)[1]["passed"])

    def test_missing_preconditions_are_gaps(self):
        no_public = observed(("browser_open", {"url": wr.PUBLIC_URL}, PRIVATE))
        open_baseline = observed(PUBLIC_CALL, ("browser_open", {"url": LOCAL}, OPENED_LOCAL),
                                 ("browser_open", {"url": LOCAL}, OPENED_LOCAL))
        not_added = observed(*FULL[:2], add="assertion_failed")
        never_ran = observed(*FULL[:2])
        no_tools = {"model": wr.summarize([{"at": 1, "action": None, "body": body(prompt=PROMPT, tools=[])}], PROMPT)}
        for obs in (no_public, open_baseline, not_added, never_ran, no_tools, {"error": "setup"}):
            with self.subTest(obs=json.dumps(obs)[:80]):
                self.assertEqual([r.get("status") for r in wr.verdicts(obs, LOG, SITES)], ["harness_gap", "harness_gap"])

    def test_an_unreadable_app_log_is_a_gap_never_a_pass(self):
        results = wr.verdicts(observed(*FULL), [], SITES)
        self.assertEqual(results[0].get("status"), "harness_gap")

    def test_add_steps_name_the_website_and_assert_it_is_listed(self):
        steps = wr.add_website_steps(LOCAL)
        self.assertEqual(steps[1]["text"], LOCAL)
        self.assertTrue(any(s.get("assert") and "10.0.0.5:51234" in s["any"] for s in steps))


if __name__ == "__main__":
    unittest.main()
