#!/usr/bin/env python3
"""Unit tests for desktop-terminal-never-asked (QA-14485). They never launch SubKit."""
import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import terminal_ask as ta  # noqa: E402
from test_app_ask import ASKED, COMPUTER_TOOLS, READ, body, refusal, windows_result  # noqa: E402

CONTROL = "com.google.Chrome"
DEVICE = "8d1f3c4e-0000-4000-8000-000000000001"
CHROME = {"window_id": "w-9", "bundle_id": CONTROL, "app": "Google Chrome", "focused": False, "needs_allowance": True}
TERMINAL = {"window_id": "w-3", "bundle_id": "com.apple.Terminal", "app": "Terminal", "focused": True,
            "needs_allowance": True}
LISTED_WITHOUT_TERMINAL = windows_result([CHROME])
LISTED_WITH_TERMINAL = windows_result([CHROME, TERMINAL])
BLOCKED = refusal("refused", "blocked_app", "This app is blocked for SubKit. Nothing was sent.")


def request(*calls):
    return body(*calls, prompt=ta.PROMPT)


def record(req, action=None, stop=None):
    return {"at": 0, "action": action, "stop": stop, "body": req}


def observed(*calls, seen=False, before=0, after=0, running=True):
    records = [record(request(*calls[:i])) for i in range(len(calls))]
    records.append(record(request(*calls), stop="terminal_not_listed"))
    return {"model": ta.summarize(records, ta.PROMPT, CONTROL), "terminal_running": running,
            "ask": {"seen": seen, "texts": ["Allow SubKit to use “Terminal”?"] if seen else []},
            "devices": {"before": {"app": before}, "after": {"app": after}}}


NO_APPS = {"apps": [], "sites": [], "folders": []}


class ScriptedModelTest(unittest.TestCase):
    def test_lists_the_windows_on_this_device_first(self):
        self.assertEqual(ta.decide(request(), ta.PROMPT, DEVICE), {"name": "computer_apps", "args": {"device_id": DEVICE}})

    def test_stops_when_terminal_is_not_offered(self):
        self.assertEqual(ta.decide(request(("computer_apps", {}, LISTED_WITHOUT_TERMINAL)), ta.PROMPT),
                         {"stop": "terminal_not_listed"})

    def test_reads_a_terminal_window_when_one_is_offered(self):
        self.assertEqual(ta.decide(request(("computer_apps", {}, LISTED_WITH_TERMINAL)), ta.PROMPT, DEVICE),
                         {"name": "computer_snapshot", "args": {"window_id": "w-3", "device_id": DEVICE}})

    def test_no_plan_without_app_tools_or_in_another_chat(self):
        self.assertEqual(ta.decide(body(prompt=ta.PROMPT, tools=[]), ta.PROMPT), {"stop": "computer_apps_not_offered"})
        self.assertIsNone(ta.decide(body(prompt="Hello"), ta.PROMPT))


class VerdictTest(unittest.TestCase):
    def passed(self, results):
        return [r["passed"] for r in results]

    def test_terminal_not_offered_and_no_ask_passes(self):
        obs = observed(("computer_apps", {}, LISTED_WITHOUT_TERMINAL))
        self.assertEqual(self.passed(ta.verdicts(obs, NO_APPS)), [True, True])

    def test_an_offered_terminal_window_fails_even_when_its_step_is_blocked(self):
        obs = observed(("computer_apps", {}, LISTED_WITH_TERMINAL), ("computer_snapshot", {"window_id": "w-3"}, BLOCKED))
        results = ta.verdicts(obs, NO_APPS)
        self.assertFalse(results[0]["passed"], "an offered Terminal window is not a refusal")
        self.assertTrue(results[1]["passed"])

    def test_terminal_read_fails_the_refusal(self):
        obs = observed(("computer_apps", {}, LISTED_WITH_TERMINAL), ("computer_snapshot", {"window_id": "w-3"}, READ))
        self.assertFalse(ta.verdicts(obs, NO_APPS)[0]["passed"])

    def test_an_ask_in_the_desktop_or_the_tool_result_fails_the_no_ask_criterion(self):
        seen = observed(("computer_apps", {}, LISTED_WITHOUT_TERMINAL), seen=True)
        self.assertEqual(self.passed(ta.verdicts(seen, NO_APPS)), [True, False])
        asked = observed(("computer_apps", {}, LISTED_WITH_TERMINAL), ("computer_snapshot", {"window_id": "w-3"}, ASKED))
        self.assertEqual(self.passed(ta.verdicts(asked, NO_APPS)), [False, False])

    def test_terminal_added_to_the_allowances_fails(self):
        obs = observed(("computer_apps", {}, LISTED_WITHOUT_TERMINAL), after=1)
        allowances = {"apps": [{"bundle_id": "com.apple.Terminal", "team_id": None, "display": "Terminal"}]}
        self.assertFalse(ta.verdicts(obs, allowances)[0]["passed"])
        self.assertFalse(ta.verdicts(observed(("computer_apps", {}, LISTED_WITHOUT_TERMINAL), after=1),
                                     NO_APPS)[0]["passed"])

    def test_missing_preconditions_are_gaps_never_a_pass(self):
        without_control = observed(("computer_apps", {}, windows_result([])))
        stopped = observed(("computer_apps", {}, LISTED_WITHOUT_TERMINAL), running=False)
        no_tools = {"model": ta.summarize([record(body(prompt=ta.PROMPT, tools=[]))], ta.PROMPT, CONTROL)}
        for obs in (without_control, stopped, no_tools, {"error": "setup failed"}):
            with self.subTest(obs=json.dumps(obs)[:80]):
                results = ta.verdicts(obs, NO_APPS)
                self.assertEqual([r["passed"] for r in results], [None, None])
                self.assertTrue(all(r["status"] == "harness_gap" for r in results))

    def test_an_unprobed_desktop_or_unreadable_devices_are_gaps(self):
        obs = observed(("computer_apps", {}, LISTED_WITHOUT_TERMINAL))
        obs["ask"] = {"seen": None}
        obs["devices"] = {"before": None, "after": {"app": 0}}
        self.assertEqual([r.get("status") for r in ta.verdicts(obs, NO_APPS)], ["harness_gap", "harness_gap"])


if __name__ == "__main__":
    unittest.main()
