"""Check the registered single-workspace journey before any native interaction."""
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import expectations
import journeys


class SigninSetupTest(unittest.TestCase):
    def test_registration_matches_the_current_single_workspace_flow(self):
        case = journeys.by_id()["desktop-signin-keeps-session-not-password"]
        self.assertNotIn(case.id, expectations.check(HERE.parents[2])["skip"])
        self.assertTrue(case.signin_fixture)
        self.assertEqual(len(case.phases), 2)
        self.assertTrue(any(step.get("as") == "menu_after" for step in case.phases[1]))
        self.assertIs(case.check, journeys.check_signin_is_session_without_password)

    def test_registration_is_observed_before_any_optional_setup(self):
        case = journeys.by_id()["desktop-signin-keeps-session-not-password"]
        first = case.continuation[0]
        self.assertEqual(first["op"], "wait_text")
        self.assertEqual(first["any"], ["Device registered"])
        self.assertTrue(first["assert"])
        self.assertEqual([step["op"] for step in case.continuation], ["wait_text", "screenshot"])
