#!/usr/bin/env python3
"""QA-9: the tray capture verdict and its HTTP readback, without launching SubKit."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import journeys  # noqa: E402
import run  # noqa: E402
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


PERSON = "33333333-2222-4333-8444-555555555555"
READER_KEY_ID = "44444444-2222-4333-8444-555555555555"
SIGNIN_KEY = "sk_signin_bootstrap_secret"
VAULT_KEY = "sk_vault_setup_secret"
READER_KEY = "sk_minted_reader_secret"
SIGNIN_ENV = {"QA_SIGNIN_ORIGIN": "http://localhost:1", "QA_SIGNIN_IDP_ORIGIN": "http://localhost:2",
              "QA_SIGNIN_ENGINE_LOG": "/tmp/engine.log", "QA_SIGNIN_DRIVER": "/tmp/driver"}


class FakeEngine:
    """The fixture Engine over HTTP: the operator mints and deletes, the minted key reads."""

    def __init__(self, log, whoami=None):
        self.log, self.whoami = log, {"id": PERSON, "kind": "user"} if whoami is None else whoami

    def __call__(self, origin, key):
        engine = self

        class Client:
            def get(self, path):
                return self.request("GET", path)

            def request(self, method, path, body=None, status=200):
                engine.log.append((key, method, path.split("?")[0], body))
                if path == "/v1/identity/whoami":
                    return engine.whoami if key != READER_KEY else {"id": PERSON, "kind": "user"}
                if method == "POST" and path == "/v1/identity/api-keys":
                    return {"id": READER_KEY_ID, "plaintext_key": READER_KEY}
                if method == "DELETE":
                    return None
                return {"items": []}
        return Client()


class OperatorKeyTest(unittest.TestCase):
    def setUp(self):
        self.runtime = Path(tempfile.mkdtemp())

    def vault_setup(self):
        path = self.runtime / tc.SETUP
        path.parent.mkdir(parents=True)
        path.write_text(json.dumps({"api_key": VAULT_KEY, "user_id": PERSON, "tenant_id": "t"}))

    def collect(self, environ, whoami=None):
        log = []
        context = SimpleNamespace(signin_origin="http://localhost:4100", capture_text=TEXT,
                                  captures={"chat_at": "2026-12-18T02:00:20.000Z"})
        with patch.object(tc, "_engine", FakeEngine(log, whoami)):
            found = tc.collect(context, {**environ, "QA_RUNTIME": str(self.runtime)})
        return found, log

    def test_signin_readback_key_is_the_operator_and_whoami_names_the_person(self):
        self.vault_setup()  # the handed-over key wins over the fallback
        found, log = self.collect({"QA_SIGNIN_READBACK_KEY": SIGNIN_KEY})
        self.assertEqual(log[0], (SIGNIN_KEY, "GET", "/v1/identity/whoami", None))
        minted = [row for row in log if row[1] == "POST"]
        self.assertEqual(len(minted), 1)
        self.assertEqual(minted[0][0], SIGNIN_KEY)
        self.assertEqual((minted[0][3]["owner_kind"], minted[0][3]["owner_id"]), ("user", PERSON))
        self.assertNotIn(VAULT_KEY, [row[0] for row in log])
        self.assertEqual(found["operator"], "sign-in fixture readback key")

    def test_vault_setup_is_the_fallback_operator(self):
        self.vault_setup()
        found, log = self.collect({})
        minted = [row for row in log if row[1] == "POST"]
        self.assertEqual(minted[0][0], VAULT_KEY)
        self.assertEqual(minted[0][3]["owner_id"], PERSON)
        self.assertNotIn((VAULT_KEY, "GET", "/v1/identity/whoami", None), log)
        self.assertEqual(found["operator"], "vault-setup.json")

    def test_the_minted_reader_key_reads_and_is_deleted_afterwards(self):
        for environ, setup in (({"QA_SIGNIN_READBACK_KEY": SIGNIN_KEY}, False), ({}, True)):
            with self.subTest(setup=setup):
                self.runtime = Path(tempfile.mkdtemp())
                if setup:
                    self.vault_setup()
                found, log = self.collect(environ)
                reads = [row for row in log if row[0] == READER_KEY]
                self.assertIn((READER_KEY, "GET", "/v1/identity/whoami", None), reads)
                self.assertIn((READER_KEY, "GET", "/v1/intake/items", None), reads)
                self.assertEqual(log[-1][1:3], ("DELETE", "/v1/identity/api-keys/" + READER_KEY_ID))
                for secret in (SIGNIN_KEY, VAULT_KEY, READER_KEY):
                    self.assertNotIn(secret, json.dumps(found))

    def test_a_readback_key_that_is_not_a_person_does_not_mint(self):
        for whoami in ({"id": PERSON, "kind": "system_account"}, {"id": "not-a-uuid", "kind": "user"}, {}):
            with self.subTest(whoami):
                with self.assertRaises((RuntimeError, ValueError)):
                    self.collect({"QA_SIGNIN_READBACK_KEY": SIGNIN_KEY}, whoami)

    def test_no_operator_key_at_all_is_an_error_not_a_silent_pass(self):
        with self.assertRaises(RuntimeError):
            self.collect({})

    def test_readback_is_available_from_either_source(self):
        self.assertFalse(tc.readback_available({}, str(self.runtime)))
        self.assertFalse(tc.readback_available({}, None))
        self.assertFalse(tc.readback_available({"QA_SIGNIN_READBACK_KEY": ""}, str(self.runtime)))
        self.assertTrue(tc.readback_available({"QA_SIGNIN_READBACK_KEY": SIGNIN_KEY}, None))
        self.vault_setup()
        self.assertTrue(tc.readback_available({}, str(self.runtime)))


class SkipTest(unittest.TestCase):
    def test_without_either_key_source_the_case_is_skipped_with_the_readback_wording(self):
        case = journeys.by_id()[tc.CASE_ID]
        runtime = tempfile.mkdtemp()
        with patch.dict(run.os.environ, {**SIGNIN_ENV, "QA_RUNTIME": runtime}, clear=True):
            reason = run.skip_reason(case, {})
            self.assertEqual(reason, "skipped: the sign-in fixture provided no readback key for the "
                                     "independent HTTP readback")
        with patch.dict(run.os.environ, {**SIGNIN_ENV, "QA_RUNTIME": runtime,
                                         "QA_SIGNIN_READBACK_KEY": SIGNIN_KEY}, clear=True):
            self.assertIsNone(run.skip_reason(case, {}))
        (Path(runtime) / tc.SETUP).parent.mkdir(parents=True)
        (Path(runtime) / tc.SETUP).write_text("{}")
        with patch.dict(run.os.environ, {**SIGNIN_ENV, "QA_RUNTIME": runtime}, clear=True):
            self.assertIsNone(run.skip_reason(case, {}))

    def test_the_run_has_no_separate_blocked_text_for_a_missing_operator_key(self):
        self.assertFalse("has no operator key" in (HERE / "run.py").read_text())


if __name__ == "__main__":
    unittest.main()
