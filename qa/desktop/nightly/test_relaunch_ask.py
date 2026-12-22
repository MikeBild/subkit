#!/usr/bin/env python3
"""Unit tests for desktop-allowed-app-survives-relaunch (QA-14485). They never launch SubKit."""
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import app_ask as aa  # noqa: E402
import relaunch_ask as ra  # noqa: E402
from test_app_ask import ASKED, BUNDLE, DISPLAY, HELPER_REFUSED, READ, TEAM, TEXTEDIT, body, windows_result  # noqa: E402

PROMPT = ra.prompt(DISPLAY)
DEVICE = "8d1f3c4e-0000-4000-8000-000000000002"
ALLOWED = windows_result([TEXTEDIT, {"window_id": "w-12", "bundle_id": BUNDLE, "app": DISPLAY, "title": "QA",
                                     "focused": True, "view_only": False}])
NEEDS = windows_result([TEXTEDIT, {"window_id": "w-12", "bundle_id": BUNDLE, "app": DISPLAY, "focused": True,
                                   "needs_allowance": True}])
ENTRY = {"bundle_id": BUNDLE, "team_id": TEAM, "display": DISPLAY}
FIRST = {"target": {"bundle_id": BUNDLE, "display": DISPLAY, "team_id": TEAM},
         "ask": {"seen": True, "answered": True}, "devices": {"before": {"app": 0}, "after": {"app": 1}}}


def request(*calls):
    return body(*calls, prompt=PROMPT)


def again(*calls, seen=False, after=1):
    records = [{"at": i, "action": "x", "stop": None, "body": request(*calls[:i])} for i in range(len(calls))]
    records.append({"at": len(calls), "action": None, "stop": None, "body": request(*calls)})
    return {"model": aa.summarize(records, PROMPT, BUNDLE), "ask": {"seen": seen, "texts": []},
            "devices": {"before": {"app": 1}, "after": {"app": after}}}


class ScriptedModelTest(unittest.TestCase):
    def test_lists_then_reads_the_target_window_on_this_device(self):
        self.assertEqual(ra.decide(request(), PROMPT, BUNDLE, DEVICE),
                         {"name": "computer_apps", "args": {"device_id": DEVICE}})
        self.assertEqual(ra.decide(request(("computer_apps", {}, ALLOWED)), PROMPT, BUNDLE, DEVICE),
                         {"name": "computer_snapshot", "args": {"window_id": "w-12", "device_id": DEVICE}})

    def test_reads_once_and_never_retries(self):
        self.assertIsNone(ra.decide(request(("computer_apps", {}, NEEDS), ("computer_snapshot", {"window_id": "w-12"},
                                                                              ASKED)), PROMPT, BUNDLE))

    def test_stops_when_the_target_is_not_listed(self):
        self.assertEqual(ra.decide(request(("computer_apps", {}, windows_result([TEXTEDIT]))), PROMPT, BUNDLE),
                         {"stop": "target_not_listed"})


class VerdictTest(unittest.TestCase):
    def verdict(self, second, before_quit=None, after_relaunch=None, first=None):
        return ra.verdicts(first or FIRST, second, before_quit or {"apps": [ENTRY]},
                           after_relaunch if after_relaunch is not None else {"apps": [ENTRY]})

    def test_still_allowed_without_a_new_ask_passes(self):
        second = again(("computer_apps", {}, ALLOWED), ("computer_snapshot", {"window_id": "w-12"}, READ))
        self.assertEqual([r["passed"] for r in self.verdict(second)], [True, True])

    def test_a_read_that_fails_for_another_reason_does_not_fail_these_criteria(self):
        second = again(("computer_apps", {}, ALLOWED), ("computer_snapshot", {"window_id": "w-12"}, HELPER_REFUSED))
        self.assertEqual([r["passed"] for r in self.verdict(second)], [True, True])

    def test_asking_again_after_the_relaunch_fails_both(self):
        second = again(("computer_apps", {}, NEEDS), ("computer_snapshot", {"window_id": "w-12"}, ASKED), seen=True)
        self.assertEqual([r["passed"] for r in self.verdict(second)], [False, False])

    def test_lost_allowance_fails_the_first_criterion(self):
        second = again(("computer_apps", {}, ALLOWED), ("computer_snapshot", {"window_id": "w-12"}, READ))
        self.assertFalse(self.verdict(second, after_relaunch={"apps": []})[0]["passed"])
        other_team = {"apps": [{**ENTRY, "team_id": "ZZZZZZZZZZ"}]}
        self.assertFalse(self.verdict(second, after_relaunch=other_team)[0]["passed"])
        dropped = again(("computer_apps", {}, ALLOWED), ("computer_snapshot", {"window_id": "w-12"}, READ), after=0)
        self.assertFalse(self.verdict(dropped)[0]["passed"])

    def test_an_ask_the_probe_saw_fails_the_second_criterion(self):
        second = again(("computer_apps", {}, ALLOWED), ("computer_snapshot", {"window_id": "w-12"}, READ), seen=True)
        self.assertEqual([r["passed"] for r in self.verdict(second)], [True, False])

    def test_an_app_never_allowed_before_the_relaunch_is_a_gap(self):
        second = again(("computer_apps", {}, ALLOWED), ("computer_snapshot", {"window_id": "w-12"}, READ))
        not_answered = {**FIRST, "ask": {"seen": True, "answered": False}}
        for first, before_quit in ((not_answered, {"apps": [ENTRY]}), (FIRST, {"apps": []}),
                                   ({"error": "setup"}, {"apps": [ENTRY]})):
            results = ra.verdicts(first, second, before_quit, {"apps": [ENTRY]})
            self.assertEqual([r.get("status") for r in results], ["harness_gap", "harness_gap"])

    def test_a_second_chat_without_tools_or_target_is_a_gap(self):
        unlisted = again(("computer_apps", {}, windows_result([TEXTEDIT])))
        for second in (unlisted, {"error": "chat"}, {}):
            self.assertEqual([r["passed"] for r in self.verdict(second)], [None, None])


if __name__ == "__main__":
    unittest.main()
