#!/usr/bin/env python3
"""bug #28: journey desktop-invitation-expired-says-so ended `skipped` in nightly 45905520524 (v13.1.2)
with “the release no longer contains the quoted expectation”.

Offline reproduction: fixtures/.../release-source/ holds verbatim excerpts of the v13.1.2 release
(product commit 96baf39e): line 62 of the Desktop guide and the invitation entries of i18n.ts.
The guide rewrote the sentence to “An invitation that has expired or was withdrawn says so. Ask the
person who invited you for a new one.”, while the app copy the journey asserts stayed the same.
"""
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import expectations  # noqa: E402
import journeys as catalog  # noqa: E402

RELEASE = HERE / "fixtures/hosted-nightly-desktop-v13.1.2-45905520524/release-source"
JOURNEY = "desktop-invitation-expired-says-so"


def journey():
    return next(j for j in catalog.JOURNEYS if j.id == JOURNEY)


class InvitationExpiredQuoteTest(unittest.TestCase):
    def test_bug_28_quotes_are_found_in_the_v13_1_2_release(self):
        result = expectations.check(RELEASE)
        self.assertNotIn(JOURNEY, result["skip"])
        self.assertEqual(result["lines"][JOURNEY], [[catalog.GUIDE, 1], [catalog.COPY, 1]])

    def test_guide_quote_is_the_current_promise(self):
        guide = [quote for path, _, quote in journey().basis if path == catalog.GUIDE]
        self.assertEqual(guide, ["An invitation that has expired or was withdrawn says so. "
                                 "Ask the person who invited you for a new one."])

    def test_on_screen_assertions_are_unchanged(self):
        j = journey()
        self.assertIn("This invitation has expired", j.expected)
        self.assertIn("Ask the person who invited you for a new invitation.", j.expected)
        copy = (RELEASE / catalog.COPY).read_text()
        self.assertIn("This invitation has expired", copy)
        self.assertIn("Ask the person who invited you for a new invitation.", copy)


if __name__ == "__main__":
    unittest.main()
