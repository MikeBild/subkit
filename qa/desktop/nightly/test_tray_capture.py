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


# Titles SubKit shows only as macOS system notifications (apps/desktop/src/main/shell-ui.ts announceSent,
# settings-flow.ts showExample), never as text in one of its windows, which is all the driver reads.
NOTIFICATION_TITLES = ("Note in the inbox", "Notiz im Eingang", "Notifications are on",
                       "Benachrichtigungen sind an")


class NoteSentStepTest(unittest.TestCase):
    """Hosted run 50821659479: the journey waited for “Note in the inbox” in the app and failed at step 10."""

    def steps(self):
        return [step for phase in journeys.by_id()[tc.CASE_ID].phases for step in phase]

    def test_no_journey_asserts_a_system_notification_title_inside_the_app(self):
        for journey in journeys.JOURNEYS:
            for step in [s for phase in journey.phases for s in phase] + list(journey.continuation or []):
                if step["op"] in {"wait_text", "assert_text"} and not step.get("optional"):
                    labels = step.get("any", []) + step.get("all", [])
                    with self.subTest(journey=journey.id, step=step.get("label")):
                        self.assertFalse([t for t in NOTIFICATION_TITLES if t in labels], step)

    def test_the_sent_note_is_seen_by_its_window_closing_before_the_inbox(self):
        steps = self.steps()
        send = steps.index({"op": "key", "key": "return", "modifiers": ["cmd"]})
        inbox = steps.index({"op": "tray_press", "any": ["Inbox"], "contains": True})
        between = steps[send + 1:inbox]
        closed = [s for s in between if s["op"] == "absent_text"]
        self.assertEqual(len(closed), 1, between)
        self.assertEqual(closed[0]["any"], ["What do you want to capture?"])
        self.assertTrue(closed[0]["assert"])
        # The window closes 900 ms after the send (shell-ui.ts SENT_CLOSE_MS); leave the request time to it.
        self.assertGreaterEqual(closed[0]["settle"], 3)
        self.assertFalse([s for s in between if s["op"] == "wait_text" and not s.get("optional")], between)

    def test_the_journey_still_reaches_inbox_and_review_in_chat(self):
        ops = [(s["op"], s.get("any")) for s in self.steps()]
        inbox = ops.index(("tray_press", ["Inbox"]))
        review = ops.index(("press", [tc.REVIEW_IN_CHAT]))
        self.assertLess(inbox, review)



class ReviewTabStepTest(unittest.TestCase):
    """Hosted run 51105038676: the item opened on Content and the journey waited there for “Review in chat”.

    The Inbox item detail renders “Review in chat” only in the Review tab panel (apps/cockpit/src/features/
    knowledge/inbox.tsx review panel, Radix TabsContent renders only the active panel), and a fresh capture
    opens on Content (firstTab: status "review" or open proposals, otherwise "content").
    """

    def steps(self):
        return [step for phase in journeys.by_id()[tc.CASE_ID].phases for step in phase]

    def test_the_review_tab_is_selected_between_opening_the_item_and_review_in_chat(self):
        steps = self.steps()
        opened = steps.index(press_capture := next(s for s in steps if s["op"] == "press"
                                                   and s["any"] == ["{capture_text}"]))
        wait = next(i for i, s in enumerate(steps) if s["op"] == "wait_text" and s["any"] == [tc.REVIEW_IN_CHAT])
        self.assertEqual(press_capture["roles"], ["AXButton"])
        self.assertFalse(press_capture["contains"])
        self.assertFalse(press_capture["click"])
        tabs = [s for s in steps[opened + 1:wait] if s["op"] == "press" and s["any"] == [tc.REVIEW_TAB]]
        self.assertEqual(len(tabs), 1, steps[opened + 1:wait])
        # Only the tab itself (Chromium maps role=tab to AXRadioButton), never a button whose label contains
        # “Review”; contains=True keeps the count suffix of “Review · 2” when SubKit already has a suggestion.
        self.assertEqual(set(tabs[0]["roles"]), {"AXRadioButton", "AXTab"})
        self.assertTrue(tabs[0]["contains"])
        # Radix activates a tab on pointer down or focus; a real pointer click does both.
        self.assertTrue(tabs[0]["click"])

    def test_review_in_chat_is_awaited_on_the_review_tab_before_it_is_pressed(self):
        ops = [(s["op"], s.get("any")) for s in self.steps()]
        tab = ops.index(("press", [tc.REVIEW_TAB]))
        wait = ops.index(("wait_text", [tc.REVIEW_IN_CHAT]))
        chat = ops.index(("press", [tc.REVIEW_IN_CHAT]))
        self.assertLess(tab, wait)
        self.assertLess(wait, chat)

    def test_the_tab_label_is_the_shipped_review_tab_label(self):
        i18n = (HERE.parents[2] / "apps/cockpit/src/lib/i18n/kn.ts").read_text()
        self.assertIn(f'"kn.tab.review": "{tc.REVIEW_TAB}"', i18n)
        self.assertIn(f'"kn.inbox.reviewInChat": "{tc.REVIEW_IN_CHAT}"', i18n)

# Hosted run 51761157137 (v14.18.6, a1ae2cd90): every criterion held, but the continued sign-in phase asserted
# “Allow notifications” while the app already showed the final onboarding step, and the receipt listed the
# phase-1 driver steps as not_run.
RUN_51761157137 = HERE / "fixtures/hosted-nightly-desktop-v14.18.6-51761157137" / tc.CASE_ID


def hosted(name):
    return json.loads((RUN_51761157137 / name / "transcript.json").read_text())


def matches(texts, wanted, contains=True):
    return any(w == t or (contains and w.lower() in t.lower()) for t in texts for w in wanted)


class FakeApp:
    """The onboarding screens the driver sees: each screen is (texts, {pressed label: next screen})."""

    def __init__(self, screens):
        self.screens, self.at, self.runs = screens, 0, []

    def run(self, steps):
        """One driver invocation: the transcript shape of driver.swift (rows, first failing step, captures)."""
        self.runs.append(steps)
        rows, captures, failed = [], {}, None
        for index, step in enumerate(steps):
            texts, moves = self.screens[self.at]
            wanted = step.get("any", [])
            if step["op"] == "wait_text":
                ok = matches(texts, wanted, step.get("contains", True))
            elif step["op"] == "probe_text":
                captures[step["as"]] = ok = matches(texts, wanted, step.get("contains", True))
                ok = True
            elif step["op"] == "press":
                hit = next((w for w in wanted if w in moves), None)
                ok = hit is not None
                if ok:
                    self.at = moves[hit]
            else:
                ok = True
            row = {"index": index, "op": step["op"], "ok": ok, "assert": bool(step.get("assert")), "detail": {}}
            rows.append(row)
            if not ok and not step.get("optional"):
                failed = {**row, "detail": {"visible": list(texts)}}
                break
        status = "completed" if failed is None else ("assertion_failed" if failed["assert"] else "step_failed")
        return {"status": status, "steps": rows, "captures": captures, "pid": 4242,
                **({"failed_step": failed} if failed else {})}


FINAL_STEP = (hosted("phase-0-continued")["failed_step"]["detail"]["visible"], {})
NOTIFICATIONS = (["Allow notifications", "Not now", "Next"], {"Not now": 0, "Next": 1})
DIAGNOSTICS = (["Diagnostics", "Not now", "Next"], {"Not now": 1, "Next": 2})


class ContinuedOnboardingTest(unittest.TestCase):
    """The pages after the browser sign-in are setup, not a criterion: assert them only when SubKit shows them."""

    def continuation(self):
        return journeys.by_id()[tc.CASE_ID].continuation

    def test_the_hosted_final_step_screen_still_fails_the_old_unconditional_pages(self):
        # The replay's fake screen reproduces the hosted failure for the steps that ran in run 51761157137.
        old = [journeys.text("Allow notifications", timeout=30, assert_=True)]
        self.assertEqual(FakeApp([FINAL_STEP]).run(old)["status"], "assertion_failed")

    def test_replay_of_run_51761157137_the_final_onboarding_step_completes_the_continuation(self):
        app = FakeApp([FINAL_STEP])
        continued = run.run_continuation(self.continuation(), lambda position, steps: app.run(steps))
        self.assertEqual(continued["status"], "completed", continued.get("failed_step"))
        pressed = [s for steps in app.runs for s in steps if s["op"] == "press"]
        self.assertEqual(pressed, [], "no setup page may be pressed when SubKit does not show it")
        skipped = [row for row in continued["steps"] if row.get("skipped")]
        self.assertEqual({row["op"] for row in skipped}, {"press", "wait_text"})
        self.assertEqual([row["index"] for row in continued["steps"]], list(range(len(self.continuation()))))
        registered = [row for row in continued["steps"] if row["op"] == "wait_text" and not row.get("skipped")]
        self.assertTrue(all(row["ok"] for row in registered))

    def test_replay_of_run_51761157137_passes_the_journey_when_every_readback_held(self):
        app = FakeApp([FINAL_STEP])
        continued = run.run_continuation(self.continuation(), lambda position, steps: app.run(steps))
        readbacks = [{"name": name, "passed": True} for name in ("tray titles", "capture in the Inbox", "chat reference")]
        status, reason = run.classify([hosted("phase-0"), continued, hosted("phase-1")], readbacks, None, None)
        self.assertEqual((status, reason), ("passed", "all steps and readbacks passed"))

    def test_shown_notification_and_diagnostics_pages_are_declined_and_asserted(self):
        app = FakeApp([NOTIFICATIONS, DIAGNOSTICS, FINAL_STEP])
        continued = run.run_continuation(self.continuation(), lambda position, steps: app.run(steps))
        self.assertEqual(continued["status"], "completed", continued.get("failed_step"))
        self.assertFalse([row for row in continued["steps"] if row.get("skipped")])
        self.assertEqual(app.at, 2)
        names = [a["name"] for a in run.driver_assertions([("phase 0 continued", continued, self.continuation())])
                 if a["status"] == "passed"]
        self.assertIn("driver phase 0 continued step 4 (wait_text)", names)  # Diagnostics, asserted when shown

    def test_a_shown_notifications_page_without_diagnostics_still_fails(self):
        stuck = (["Allow notifications", "Not now", "Next"], {"Not now": 0, "Next": 0})
        app = FakeApp([stuck])
        continued = run.run_continuation(self.continuation(), lambda position, steps: app.run(steps))
        self.assertEqual(continued["status"], "assertion_failed")
        self.assertEqual(continued["failed_step"]["index"], 4)

    def test_neither_page_nor_final_step_fails_at_the_first_step(self):
        app = FakeApp([(["Waiting for confirmation in the browser"], {})])
        continued = run.run_continuation(self.continuation(), lambda position, steps: app.run(steps))
        self.assertEqual(continued["status"], "assertion_failed")
        self.assertEqual(continued["failed_step"]["index"], 0)
        self.assertEqual(len(app.runs), 1)


class PhaseReceiptTest(unittest.TestCase):
    """result.json maps each driver step to the transcript of its own phase, not to the n-th transcript."""

    def recorded(self):
        journey = journeys.by_id()[tc.CASE_ID]
        context = run.Context(journey, Path(tempfile.mkdtemp()), "14.18.6", "test")
        context.record("phase 0", hosted("phase-0"), journey.phases[0])
        context.record("phase 0 continued", hosted("phase-0-continued"), journey.continuation)
        context.record("phase 1", hosted("phase-1"), journey.phases[1])
        return context

    def test_replay_of_run_51761157137_reports_phase_1_steps_as_passed(self):
        context = self.recorded()
        self.assertEqual(len(context.transcripts), 3)
        rows = {a["name"]: a for a in run.driver_assertions(context.legs)}
        phase_1 = {name: row for name, row in rows.items() if name.startswith("driver phase 1 ")}
        expected = [f"driver phase 1 step {i} (wait_text)" for i in (6, 13, 17, 20)]
        self.assertEqual(sorted(phase_1), sorted(expected + ["driver phase 1 step 10 (absent_text)"]))
        for name, row in phase_1.items():
            with self.subTest(name):
                self.assertEqual(row["status"], "passed")
                self.assertIs(row["passed"], True)
                self.assertIsNotNone(row["observed"])

    def test_the_continued_phase_has_its_own_rows(self):
        rows = {a["name"]: a for a in run.driver_assertions(self.recorded().legs)}
        failed = rows["driver phase 0 continued step 0 (wait_text)"]
        self.assertEqual(failed["status"], "failed")
        self.assertIn("Device registered", failed["observed"]["visible"])

    def test_a_skipped_setup_step_is_reported_as_skipped_not_failed(self):
        app = FakeApp([FINAL_STEP])
        journey = journeys.by_id()[tc.CASE_ID]
        continued = run.run_continuation(journey.continuation, lambda position, steps: app.run(steps))
        rows = run.driver_assertions([("phase 0 continued", continued, journey.continuation)])
        diagnostics = next(a for a in rows if a["expected"].get("any") == ["Diagnostics"])
        self.assertEqual(diagnostics["status"], "skipped")
        self.assertIsNone(diagnostics["passed"])

    def test_the_diagnosis_names_the_continued_phase(self):
        import diagnosis
        context = self.recorded()
        result = {"id": tc.CASE_ID, "status": "failed", "assertions": []}
        stage = diagnosis.diagnose(result, context.transcripts, None, [name for name, _, _ in context.legs])["stage"]
        self.assertTrue(stage.startswith("phase 0 continued step 0 (wait_text"), stage)

    def test_every_transcript_of_a_journey_is_recorded_with_its_steps(self):
        source = (HERE / "run.py").read_text()
        self.assertEqual(source.count("ctx.transcripts.append("), 0, "record transcripts with ctx.record(name, ...)")


PERSON = "33333333-2222-4333-8444-555555555555"
READER_KEY_ID = "44444444-2222-4333-8444-555555555555"
SIGNIN_KEY = "sk_signin_bootstrap_secret"
VAULT_KEY = "sk_vault_setup_secret"
READER_KEY = "sk_minted_reader_secret"
SYSTEM_ACCOUNT = "55555555-2222-4333-8444-555555555555"
# The bootstrap admin key the sign-in fixture hands over belongs to the workspace's system account
# (apps/engine/src/onboarding/bootstrap.ts consume), so its whoami is not the signed-in person.
BOOTSTRAP_WHOAMI = {"id": SYSTEM_ACCOUNT, "kind": "system_account"}
USERS = [{"id": "66666666-2222-4333-8444-555555555555", "email": "someone@example.test"},
         {"id": PERSON, "email": "desktop-fixture@example.test"}]
SIGNIN_ENV = {"QA_SIGNIN_ORIGIN": "http://localhost:1", "QA_SIGNIN_IDP_ORIGIN": "http://localhost:2",
              "QA_SIGNIN_ENGINE_LOG": "/tmp/engine.log", "QA_SIGNIN_DRIVER": "/tmp/driver"}


class FakeEngine:
    """The fixture Engine over HTTP: the operator mints and deletes, the minted key reads."""

    def __init__(self, log, whoami=None, users=None):
        self.log, self.whoami = log, BOOTSTRAP_WHOAMI if whoami is None else whoami
        self.users = USERS if users is None else users

    def __call__(self, origin, key):
        engine = self

        class Client:
            def get(self, path):
                return self.request("GET", path)

            def request(self, method, path, body=None, status=200):
                engine.log.append((key, method, path.split("?")[0], body))
                if path == "/v1/identity/whoami":
                    return engine.whoami if key != READER_KEY else {"id": PERSON, "kind": "user"}
                if path.split("?")[0] == "/v1/identity/users" and key != READER_KEY:
                    return {"items": engine.users}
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

    def collect(self, environ, whoami=None, users=None):
        log = []
        context = SimpleNamespace(signin_origin="http://localhost:4100", capture_text=TEXT,
                                  captures={"chat_at": "2026-12-18T02:00:20.000Z"})
        with patch.object(tc, "_engine", FakeEngine(log, whoami, users)):
            found = tc.collect(context, {**environ, "QA_RUNTIME": str(self.runtime)})
        return found, log

    def test_signin_readback_key_is_the_operator_and_the_fixture_email_names_the_person(self):
        self.vault_setup()  # the handed-over key wins over the fallback
        found, log = self.collect({"QA_SIGNIN_READBACK_KEY": SIGNIN_KEY})
        self.assertEqual(log[0], (SIGNIN_KEY, "GET", "/v1/identity/whoami", None))
        self.assertIn((SIGNIN_KEY, "GET", "/v1/identity/users", None), log)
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

    def test_a_readback_key_of_a_person_is_that_person(self):
        found, log = self.collect({"QA_SIGNIN_READBACK_KEY": SIGNIN_KEY}, {"id": PERSON, "kind": "user"}, [])
        minted = [row for row in log if row[1] == "POST"]
        self.assertEqual(minted[0][3]["owner_id"], PERSON)
        self.assertNotIn((SIGNIN_KEY, "GET", "/v1/identity/users", None), log)
        self.assertEqual(found["operator"], "sign-in fixture readback key")

    def test_no_or_several_fixture_users_does_not_mint(self):
        twice = USERS + [{"id": OTHER, "email": tc.FIXTURE_EMAIL.upper()}]
        for users in ([], USERS[:1], twice):
            with self.subTest(users=len(users)):
                log = []
                with self.assertRaisesRegex(RuntimeError, "fixture person"):
                    log = self.collect({"QA_SIGNIN_READBACK_KEY": SIGNIN_KEY}, None, users)[1]
                self.assertNotIn("POST", [row[1] for row in log])

    def test_a_malformed_whoami_does_not_mint(self):
        for whoami in ({"id": "not-a-uuid", "kind": "user"}, {}):
            with self.subTest(whoami):
                with self.assertRaises((RuntimeError, ValueError)):
                    self.collect({"QA_SIGNIN_READBACK_KEY": SIGNIN_KEY}, whoami, [])

    def test_fixture_email_is_the_one_the_fixtures_sign_in_and_bootstrap_with(self):
        desktop = HERE.parent
        self.assertIn(f'EMAIL="{tc.FIXTURE_EMAIL}"', (desktop / "oidc-server-fixture/run.sh").read_text())
        self.assertIn(f"--arg email '{tc.FIXTURE_EMAIL}'", (desktop / "configure-runtime-oidc.sh").read_text())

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
