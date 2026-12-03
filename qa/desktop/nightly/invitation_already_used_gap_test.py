#!/usr/bin/env python3
"""bug #33: journey desktop-invitation-already-used-says-so ended `skipped` in nightly 45905520524 (v13.1.2)
with “the release no longer contains the quoted expectation”, the same cause as its siblings in #28 and #32.

Offline reproduction: fixtures/.../release-source/ holds verbatim excerpts of the v13.1.2 release
(product commit 96baf39e): line 62 of the Desktop guide and the invitation entries of i18n.ts,
including `invite.used` and `invite.signInInstead`. The guide now says “An invitation that was already
used says so too. Your account already exists, so go back, connect the server and sign in.”, and the
app pairs the title `invite.used` with the body `invite.signInInstead` (invite-model.ts REFUSAL_BODY),
no longer with `invite.askNew`. The journey must assert that promise, or the fixed quote would turn the
skip into a false product failure.
"""
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import expectations  # noqa: E402
import journeys as catalog  # noqa: E402

RELEASE = HERE / "fixtures/hosted-nightly-desktop-v13.1.2-45905520524/release-source"
JOURNEY = "desktop-invitation-already-used-says-so"
TITLE = "This invitation was already used"
SIGN_IN = "Go back, connect the server and sign in."
ASK_NEW = "Ask the person who invited you for a new invitation."


def journey():
    return next(j for j in catalog.JOURNEYS if j.id == JOURNEY)


def asserted_texts(j):
    return [label for phase in j.phases for step in phase
            if step.get("op") == "wait_text" and step.get("assert") for label in step["any"]]


class InvitationAlreadyUsedQuoteTest(unittest.TestCase):
    def test_bug_33_quotes_are_found_in_the_v13_1_2_release(self):
        result = expectations.check(RELEASE)
        self.assertNotIn(JOURNEY, result["skip"])
        self.assertEqual(result["lines"][JOURNEY], [[catalog.GUIDE, 1], [catalog.COPY, 8], [catalog.COPY, 16]])

    def test_guide_quote_is_the_current_promise(self):
        guide = [quote for path, _, quote in journey().basis if path == catalog.GUIDE]
        self.assertEqual(guide, ["An invitation that was already used says so too. "
                                 "Your account already exists, so go back, connect the server and sign in."])

    def test_on_screen_assertions_follow_the_release_copy(self):
        j = journey()
        self.assertIn(TITLE, j.expected)
        self.assertIn(SIGN_IN, j.expected)
        self.assertNotIn("new invitation", j.expected)
        texts = asserted_texts(j)
        self.assertIn(TITLE, texts)
        self.assertIn(SIGN_IN, texts)
        self.assertNotIn(ASK_NEW, texts)
        copy = (RELEASE / catalog.COPY).read_text()
        self.assertIn(TITLE, copy)
        self.assertIn(SIGN_IN, copy)
        self.assertEqual(j.receiver, catalog.invite_fixture(409, {"code": "invite_already_redeemed"}))

    def test_siblings_still_ask_for_a_new_invitation(self):
        for sibling in ("desktop-invitation-expired-says-so", "desktop-invitation-withdrawn-says-so"):
            j = next(j for j in catalog.JOURNEYS if j.id == sibling)
            self.assertIn(ASK_NEW, asserted_texts(j), sibling)
            self.assertNotIn(SIGN_IN, asserted_texts(j), sibling)


if __name__ == "__main__":
    unittest.main()
