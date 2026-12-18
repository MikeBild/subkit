#!/usr/bin/env python3
"""QA-9: the tray capture verdict and its HTTP readback, without launching SubKit."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import journeys  # noqa: E402
import tray_capture as tc  # noqa: E402

ITEM = "11111111-2222-4333-8444-555555555555"
OTHER = "99999999-2222-4333-8444-555555555555"
CHAT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
TEXT = tc.capture_text("abc123")
MENU = [{"title": t, "enabled": True} for t in
        ("Open SubKit", "Inbox (2)", "Quick note …", "", "Report a problem…", "Pause for 1 hour", "Settings…",
         "", "Quit SubKit")]


def ctx(menu=None, captures=None, readback=None):
    base = {"menu_signed_in": MENU if menu is None else menu, "capture_at": "2026-12-18T02:00:00.000Z",
            "chat_at": "2026-12-18T02:00:20.000Z"}
    base.update(captures or {})
    found = {"items": [{"id": ITEM, "title": TEXT, "created_at": "2026-12-18T02:00:01.500Z"}],
             "conversations": [{"id": CHAT, "created_at": "2026-12-18T02:00:22Z",
                                "messages": [{"role": "user", "content": [
                                    {"type": "text", "text": "Review selection: " + TEXT,
                                     "references": [{"type": "intake_item", "id": ITEM, "label": TEXT}]}]}]}]}
    if readback is not None:
        found = readback
    return SimpleNamespace(captures=base, readback=found, capture_text=TEXT)


def verdict(context):
    return {row["name"]: row["passed"] for row in tc.check_tray_capture(context)}


class TrayCaptureVerdictTest(unittest.TestCase):
    def test_all_criteria_pass_on_the_documented_behaviour(self):
        rows = tc.check_tray_capture(ctx())
        self.assertEqual(len(rows), 3)
        self.assertTrue(all(row["passed"] for row in rows), rows)

    def test_inbox_without_count_still_counts(self):
        menu = [dict(item, title="Inbox") if item["title"].startswith("Inbox") else item for item in MENU]
        self.assertTrue(verdict(ctx(menu=menu))[tc.TRAY])

    def test_missing_tray_entry_fails(self):
        for missing in ("Quick note …", "Pause for 1 hour", "Settings…", "Quit SubKit", "Open SubKit"):
            with self.subTest(missing):
                menu = [item for item in MENU if item["title"] != missing]
                self.assertFalse(verdict(ctx(menu=menu))[tc.TRAY])

    def test_signed_out_or_offline_connection_state_fails(self):
        for state in ("Not signed in", "No connection to the server", "Sign in again…"):
            with self.subTest(state):
                menu = [dict(item, title=state) if item["title"].startswith("Inbox") else item for item in MENU]
                self.assertFalse(verdict(ctx(menu=menu))[tc.TRAY])

    def test_disabled_inbox_entry_is_not_a_live_connection(self):
        menu = [dict(item, enabled=False) if item["title"].startswith("Inbox") else item for item in MENU]
        self.assertFalse(verdict(ctx(menu=menu))[tc.TRAY])

    def test_late_capture_fails(self):
        late = ctx()
        late.readback["items"][0]["created_at"] = "2026-12-18T02:00:11.000Z"
        self.assertFalse(verdict(late)[tc.CAPTURE])

    def test_capture_before_the_keystroke_is_not_this_capture(self):
        early = ctx()
        early.readback["items"][0]["created_at"] = "2026-12-18T01:59:00.000Z"
        self.assertFalse(verdict(early)[tc.CAPTURE])

    def test_capture_missing_or_duplicated_fails(self):
        self.assertFalse(verdict(ctx(readback={"items": [], "conversations": []}))[tc.CAPTURE])
        twice = ctx()
        twice.readback["items"].append(dict(twice.readback["items"][0], id=OTHER))
        self.assertFalse(verdict(twice)[tc.CAPTURE])

    def test_item_without_the_captured_text_fails(self):
        other = ctx()
        other.readback["items"][0]["title"] = "Something else"
        self.assertFalse(verdict(other)[tc.CAPTURE])

    def test_conversation_without_the_item_reference_fails(self):
        for refs in ([], [{"type": "intake_item", "id": OTHER}], [{"type": "skill", "id": ITEM}]):
            with self.subTest(refs):
                missing = ctx()
                missing.readback["conversations"][0]["messages"][0]["content"][0]["references"] = refs
                self.assertFalse(verdict(missing)[tc.CHAT])

    def test_conversation_from_before_the_chat_step_does_not_count(self):
        old = ctx()
        old.readback["conversations"][0]["created_at"] = "2026-12-18T01:00:00Z"
        self.assertFalse(verdict(old)[tc.CHAT])

    def test_no_readback_fails_every_readback_criterion(self):
        rows = verdict(ctx(readback={}))
        self.assertFalse(rows[tc.CAPTURE])
        self.assertFalse(rows[tc.CHAT])

    def test_unreached_steps_fail_instead_of_passing(self):
        rows = verdict(SimpleNamespace(captures={}, readback={}, capture_text=TEXT))
        self.assertEqual(set(rows.values()), {False})


class ReferenceSearchTest(unittest.TestCase):
    def test_finds_references_in_nested_message_shapes(self):
        message = {"role": "user", "content": [{"type": "text", "text": "x",
                                                 "references": [{"type": "intake_item", "id": ITEM}]}]}
        self.assertEqual(tc.references_to(message, ITEM), [{"type": "intake_item", "id": ITEM}])
        self.assertEqual(tc.references_to({"content": "plain"}, ITEM), [])


class ReadbackTest(unittest.TestCase):
    class Reader:
        def __init__(self, pages):
            self.pages, self.calls = pages, []

        def get(self, path):
            self.calls.append(path)
            for prefix, body in self.pages.items():
                if path.startswith(prefix):
                    return body
            raise RuntimeError("fixture Engine readback returned HTTP 404")

    def test_reads_the_item_by_its_unique_text_and_the_new_conversations(self):
        reader = self.Reader({
            "/v1/intake/items?": {"items": [{"id": ITEM, "title": TEXT}]},
            "/v1/conversations?": {"items": [{"id": CHAT, "created_at": "2026-12-18T02:00:22Z"},
                                              {"id": OTHER, "created_at": "2026-12-18T01:00:00Z"}]},
            "/v1/conversations/" + CHAT: {"conversation": {"id": CHAT, "created_at": "2026-12-18T02:00:22Z"},
                                          "messages": [{"role": "user", "content": []}]},
        })
        found = tc.read_back(reader, TEXT, since="2026-12-18T02:00:20.000Z")
        self.assertEqual([i["id"] for i in found["items"]], [ITEM])
        self.assertEqual([c["id"] for c in found["conversations"]], [CHAT])
        self.assertIn("q=QA-9+capture+abc123", reader.calls[0])
        self.assertNotIn("/v1/conversations/" + OTHER, reader.calls)


class RegistrationTest(unittest.TestCase):
    def test_case_is_registered_in_the_nightly_harness(self):
        case = journeys.by_id()[tc.CASE_ID]
        self.assertTrue(case.signin_fixture)
        self.assertIs(case.check, tc.check_tray_capture)
        self.assertIs(case.readback, tc.collect)
        steps = [step for phase in case.phases for step in phase]
        self.assertIn({"op": "tray_press", "any": ["Quick note …"], "contains": False}, steps)
        pressed = [s["any"] for s in steps if s["op"] == "press"]
        self.assertIn(["Review in chat"], pressed)
        self.assertNotIn(["Im Chat besprechen"], pressed)
        self.assertIn("menu_signed_in", [s.get("as") for s in steps])


if __name__ == "__main__":
    unittest.main()
