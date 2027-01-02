#!/usr/bin/env python3
"""Unit tests for the signed-in tray journeys (QA-11). They never launch SubKit."""
import json
import re
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import expectations  # noqa: E402
import journeys  # noqa: E402
import run  # noqa: E402
import tray_journeys as tray  # noqa: E402

NONCE = "qa-tray-0123abcd"
CAPTURE = "chat-first-11-tray-capture-offline-queued"
REPORT = "chat-first-13-desktop-tray-report-problem"


def item(title, body="", category="inbox", item_id="i1"):
    return {"id": item_id, "title": title, "category": category, "original_snapshot": {"body": body}}


class WaitingCaptureTest(unittest.TestCase):
    def test_a_new_entry_naming_the_waiting_note_passes(self):
        before = ["Open SubKit", "Inbox", "Quick note …"]
        after = ["Open SubKit", "No connection to the server", "1 note waiting to be sent", "Quick note …"]
        self.assertEqual(tray.waiting_capture_entries(before, after), ["1 note waiting to be sent"])

    def test_german_entry_is_recognised(self):
        self.assertEqual(tray.waiting_capture_entries([], ["1 Notiz wartet auf die Verbindung"]),
                         ["1 Notiz wartet auf die Verbindung"])

    def test_connection_status_alone_is_not_a_waiting_capture(self):
        self.assertEqual(tray.waiting_capture_entries(["Inbox"], ["No connection to the server", "Server offline"]), [])

    def test_an_entry_already_shown_before_the_capture_does_not_count(self):
        self.assertEqual(tray.waiting_capture_entries(["Note waiting"], ["Note waiting"]), [])


class DeliveryTest(unittest.TestCase):
    def test_exactly_one_matching_item_passes(self):
        items = [item("Other"), item(f"Note {NONCE}", f"Note {NONCE}", item_id="i2")]
        verdict = tray.delivered_once(items, NONCE)
        self.assertTrue(verdict["passed"])
        self.assertEqual(verdict["observed"]["matching_ids"], ["i2"])

    def test_no_item_fails(self):
        self.assertFalse(tray.delivered_once([item("Other")], NONCE)["passed"])

    def test_a_duplicate_fails(self):
        items = [item(NONCE, item_id="a"), item("x", NONCE, item_id="b")]
        verdict = tray.delivered_once(items, NONCE)
        self.assertFalse(verdict["passed"])
        self.assertEqual(verdict["observed"]["count"], 2)

    def test_missing_readback_is_a_harness_gap_not_a_product_failure(self):
        verdict = tray.delivered_once(None, NONCE)
        self.assertIsNone(verdict["passed"])
        self.assertEqual(verdict["status"], "harness_gap")


class FeedbackTest(unittest.TestCase):
    def test_one_desktop_report_passes_both_parts(self):
        body = f"{NONCE}\n\n## Diagnostics\n\n- Client: desktop\n- App version: 1.2.3"
        rows = tray.feedback_filed_once([item(f"Bug: {NONCE}", body, "feedback")], NONCE)
        self.assertEqual([r["passed"] for r in rows], [True, True])

    def test_a_report_read_back_with_its_body_and_its_snapshot_passes(self):
        body = f"{NONCE}\n\n## Diagnostics\n- Client: desktop"
        row = {**item(f"Bug report: {NONCE}", body, "feedback"), "body": body}
        rows = tray.feedback_filed_once([row], NONCE)
        self.assertEqual([r["passed"] for r in rows], [True, True])

    def test_a_report_naming_two_clients_fails_the_client_kind(self):
        row = {**item(NONCE, f"{NONCE}\n- Client: desktop", "feedback"), "body": f"{NONCE}\n- Client: browser"}
        self.assertFalse(tray.feedback_filed_once([row], NONCE)[1]["passed"])

    def test_a_browser_report_fails_the_client_kind(self):
        body = f"{NONCE}\n\n## Diagnostics\n\n- Client: browser"
        rows = tray.feedback_filed_once([item(NONCE, body, "feedback")], NONCE)
        self.assertEqual([r["passed"] for r in rows], [True, False])

    def test_a_report_filed_twice_fails_once(self):
        body = f"{NONCE}\n- Client: desktop"
        rows = tray.feedback_filed_once([item(NONCE, body, "feedback", "a"), item(NONCE, body, "feedback", "b")], NONCE)
        self.assertFalse(rows[0]["passed"])

    def test_a_report_outside_the_feedback_category_does_not_count(self):
        rows = tray.feedback_filed_once([item(NONCE, f"{NONCE}\n- Client: desktop", "inbox")], NONCE)
        self.assertFalse(rows[0]["passed"])

    def test_missing_readback_is_a_harness_gap(self):
        rows = tray.feedback_filed_once(None, NONCE)
        self.assertTrue(all(r["status"] == "harness_gap" for r in rows))


class ReadbackTest(unittest.TestCase):
    def setUp(self):
        self.seen = []
        seen = self.seen

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                seen.append({"path": self.path, "auth": self.headers.get("authorization")})
                if self.path.startswith("/v1/intake/items/"):
                    payload = item("t", "full body " + NONCE, item_id=self.path.rsplit("/", 1)[1])
                else:
                    payload = {"items": [{"id": "x1", "title": "t", "category": "inbox"}], "total": 1}
                data = json.dumps(payload).encode()
                self.send_response(200)
                self.send_header("content-type", "application/json")
                self.end_headers()
                self.wfile.write(data)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.origin = f"http://127.0.0.1:{self.server.server_address[1]}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def test_lists_and_reopens_items_with_the_readback_key(self):
        items = tray.intake_items(self.origin, "sk_test", category="feedback")
        self.assertEqual(items[0]["original_snapshot"]["body"], "full body " + NONCE)
        self.assertEqual(self.seen[0]["path"], "/v1/intake/items?limit=100&category=feedback")
        self.assertTrue(all(row["auth"] == "Bearer sk_test" for row in self.seen))

    def test_unreachable_engine_returns_none(self):
        self.assertIsNone(tray.intake_items("http://127.0.0.1:1", "sk_test"))


class ReconnectTest(unittest.TestCase):
    """bug #1621: the app reconnects with a growing delay, so it must keep running until the note arrived."""

    def resume(self, arrives_after, start=True):
        clock = {"now": 1000.0}
        calls = []
        journey = journeys.by_id()[CAPTURE]

        class Ctx:
            signin_origin = "http://localhost:1"
            nonce = NONCE
            outage = {"stopped": True}
            captures = {}

            def record(self, name, transcript, steps):
                calls.append(name)

        def sleep(seconds):
            clock["now"] += seconds

        def items(*_):
            arrived = arrives_after is not None and clock["now"] - 1000 >= arrives_after
            return [item(NONCE, NONCE)] if arrived else []

        def observe():
            calls.append("observe")
            return {"status": "completed", "captures": {"menu_reconnected": []}}

        ctx = Ctx()
        with patch.object(run, "engine_control", return_value=start), \
                patch.object(run.time, "time", lambda: clock["now"]), patch.object(run.time, "sleep", sleep), \
                patch.object(run.tray_journeys, "intake_items", items):
            run.resume_after_outage(ctx, journey, {"status": "completed"}, 1000 + journey.timeout, observe)
        return ctx, calls, clock["now"] - 1000

    def test_the_wait_covers_the_longest_reconnect_delay_of_the_app(self):
        source = (HERE.parents[2] / "packages/shared/src/backoff.ts").read_text()
        longest = int(re.search(r"BACKOFF_MAX_MS = ([0-9_]+)", source)[1].replace("_", "")) / 1000
        self.assertGreater(run.RECONNECT_SECONDS, longest)

    def test_a_note_delivered_after_a_long_delay_is_seen_before_the_app_is_read_and_ended(self):
        ctx, calls, waited = self.resume(arrives_after=58)
        self.assertTrue(ctx.outage["reconnect"]["delivered"])
        self.assertGreaterEqual(waited, 58)
        self.assertEqual(calls, ["observe", "phase 1 reconnected"])
        self.assertIn("menu_reconnected", ctx.captures)

    def test_a_note_that_never_arrives_ends_the_wait_and_still_fails(self):
        ctx, calls, waited = self.resume(arrives_after=None)
        self.assertFalse(ctx.outage["reconnect"]["delivered"])
        self.assertLess(waited, run.RECONNECT_SECONDS + 5)
        self.assertEqual(calls, ["observe", "phase 1 reconnected"])
        self.assertFalse(tray.delivered_once([], NONCE)["passed"])

    def test_an_engine_that_does_not_start_is_not_waited_for(self):
        ctx, calls, waited = self.resume(arrives_after=0, start=False)
        self.assertFalse(ctx.outage["started"])
        self.assertEqual((calls, waited), ([], 0))


class SupportCardTest(unittest.TestCase):
    """bug #1822: signed in and online, the menu bar entry opens the support card in the chat."""

    def setUp(self):
        self.journey = journeys.by_id()[REPORT]
        self.steps = self.journey.phases[1]

    def test_the_quoted_promises_exist_in_the_product(self):
        result = expectations.check(HERE.parents[2])
        self.assertNotIn(REPORT, result["skip"])
        self.assertEqual(result["lines"][REPORT], [[path, line] for path, line, _ in self.journey.basis])

    def test_sent_cannot_match_the_sent_along_label_of_the_draft(self):
        sent = next(s for s in self.steps if s.get("any") == ["Sent"])
        self.assertTrue(sent["assert"])
        self.assertFalse(sent["contains"])
        self.assertFalse(sent["ocr"])

    def test_a_report_kept_offline_or_refused_is_not_sent(self):
        refused = next(s for s in self.steps if s["op"] == "absent_text")
        self.assertTrue(refused["assert"])
        self.assertEqual(refused["any"], ["Saved offline", "Not sent"])


class JourneyShapeTest(unittest.TestCase):
    def test_both_journeys_are_signed_in_and_read_back_over_http(self):
        catalog = journeys.by_id()
        for journey_id in (CAPTURE, REPORT):
            with self.subTest(journey_id):
                journey = catalog[journey_id]
                self.assertTrue(journey.signin_fixture)
                self.assertTrue(journey.http_readback)
                self.assertTrue(journey.continuation, "the sign-in completes before the tray is used")
        self.assertTrue(catalog[CAPTURE].engine_outage, "the capture is made while the Engine is stopped")
        self.assertFalse(catalog[REPORT].engine_outage)

    def test_registration_follows_the_current_single_workspace_flow(self):
        catalog = journeys.by_id()
        for journey_id in (CAPTURE, REPORT):
            with self.subTest(journey_id):
                continuation = catalog[journey_id].continuation
                first = continuation[0]
                self.assertEqual(first["op"], "wait_text")
                self.assertEqual(first["any"], ["Device registered"])
                self.assertTrue(first["assert"])
                texts = [text for step in continuation for text in step.get("any", [])]
                self.assertNotIn("Allow notifications", texts)
                self.assertNotIn("Diagnostics", texts)

    def test_catalog_lists_both_in_the_desktop_suite(self):
        data = json.loads((HERE.parents[1] / "journeys/catalog.json").read_text())
        cases = data["suites"]["desktop-nightly"]["cases"]
        rows = {row["id"]: row for row in data["journeys"]}
        for journey_id in (CAPTURE, REPORT):
            with self.subTest(journey_id):
                self.assertIn(journey_id, cases)
                self.assertEqual(rows[journey_id]["suite"], "desktop-nightly")
                self.assertIn(rows[journey_id]["status"], ("automated", "known-failing"))

    def test_without_engine_control_or_readback_key_the_journey_is_skipped(self):
        catalog = journeys.by_id()
        signin = {"QA_SIGNIN_ORIGIN": "http://localhost:1", "QA_SIGNIN_IDP_ORIGIN": "http://localhost:2",
                  "QA_SIGNIN_ENGINE_LOG": "/tmp/engine.log", "QA_SIGNIN_DRIVER": "/tmp/driver"}
        with patch.dict(run.os.environ, signin, clear=True):
            self.assertIn("readback key", run.skip_reason(catalog[REPORT], {}))
            self.assertIn("readback key", run.skip_reason(catalog[CAPTURE], {}))
        with patch.dict(run.os.environ, {**signin, "QA_SIGNIN_READBACK_KEY": "sk"}, clear=True):
            self.assertIsNone(run.skip_reason(catalog[REPORT], {}))
            self.assertIn("stop and restart", run.skip_reason(catalog[CAPTURE], {}))
        with patch.dict(run.os.environ, {**signin, "QA_SIGNIN_READBACK_KEY": "sk",
                                         "QA_SIGNIN_ENGINE_CONTROL": "/tmp/control"}, clear=True):
            self.assertIsNone(run.skip_reason(catalog[CAPTURE], {}))

    def test_capture_check_fails_when_the_tray_never_showed_the_waiting_note(self):
        journey = journeys.by_id()[CAPTURE]

        class Ctx:
            captures = {"menu_online": [{"title": "Inbox"}], "menu_offline": [{"title": "No connection to the server"}]}
            nonce = NONCE
            readback = {"items": [item(NONCE, NONCE)]}
            transcripts = [{"status": "completed"}]
            signin = {"status": "observed_pending_relaunch"}
            outage = {"stopped": True, "started": True}

        rows = journey.check(Ctx())
        by_name = {r["name"]: r["passed"] for r in rows}
        self.assertFalse(by_name[tray.WAITING_NAME])
        self.assertTrue(by_name[tray.DELIVERED_NAME])


if __name__ == "__main__":
    unittest.main()
