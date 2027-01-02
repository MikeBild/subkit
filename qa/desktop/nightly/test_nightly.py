#!/usr/bin/env python3
"""Unit tests for the nightly Desktop harness. They never launch SubKit.

Set SUBKIT_SOURCE_ROOT to a product checkout at the release commit to also
verify that every expected result quotes the cited user-guide or UI-copy line.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import expectations  # noqa: E402
import journeys  # noqa: E402
import ledger  # noqa: E402
import receiver  # noqa: E402
import run  # noqa: E402


class CatalogTest(unittest.TestCase):
    def test_preconnect_report_requires_the_local_dialog_copy(self):
        case = "desktop-report-problem-before-connecting-copies-diagnostics"
        labels = ["Report a problem…", "What happened?", "Copy diagnostics",
                  "Briefly describe what happened. The report goes to {host}.",
                  "Credentials, paths and URL parameters are removed."]
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            copy = root / journeys.COPY
            copy.parent.mkdir(parents=True)
            guide = root / journeys.GUIDE
            guide.parent.mkdir(parents=True)
            guide.write_text("| **Report a problem…** | Opens a support request in the chat. |")
            copy.write_text("\n".join(labels))
            self.assertNotIn(case, expectations.check(root)["skip"])
            for missing in labels:
                with self.subTest(missing=missing):
                    copy.write_text("\n".join(label for label in labels if label != missing))
                    self.assertIn(case, expectations.check(root)["skip"])

    def test_ids_unique_and_baseline_size(self):
        catalog = journeys.by_id()
        self.assertGreaterEqual(len(catalog), 40)
        # QA-14476 adds desktop-personal-on-installs-browser; QA-9 the tray capture journey; QA-14480 the allow
        # and decline app-ask journeys; QA-14485 the Terminal, new-website and relaunch journeys; PROJ-9 the Rules table.
        self.assertLessEqual(len(catalog), 54 + 14 + 5 + 3 + 1)
        self.assertEqual({j.vault_plan for j in catalog.values() if j.vault_plan},
                         {"sign-in", "ask-first", "ticket", "redaction", "pay", "lookalike", "no-login",
                          "binding", "pay-expiry", "pay-drop", "pay-injection", "pay-injection-model", "pay-frame"})
        # QA-9 and QA-11 keep the catalog ids of their chat-first tray journeys.
        tray = {"chat-first-11-tray-capture-to-inbox-to-chat", "chat-first-11-tray-capture-offline-queued",
                "chat-first-13-desktop-tray-report-problem"}
        self.assertTrue(all(i.startswith("desktop-") or i in tray for i in catalog))

    def test_every_journey_is_falsifiable_and_grounded(self):
        for journey in journeys.JOURNEYS:
            with self.subTest(journey.id):
                self.assertTrue(journey.basis, "expected result must cite a guide or copy line")
                self.assertTrue(journey.check, "independent readback is mandatory")
                self.assertTrue(journey.phases and all(p[0]["op"] == "attach" for p in journey.phases))
                asserts = [s for p in journey.phases for s in p if s.get("assert")]
                self.assertTrue(asserts or journey.check, "a journey must be able to fail")
                shots = [s for p in journey.phases for s in p if s["op"] == "screenshot"]
                self.assertTrue(shots, "a screenshot after the action is required")
                limit = 420 if journey.signin_fixture else 330 if journey.update_from_previous else 120
                if journey.website_runner or journey.app_ask == "relaunch":
                    # QA-14485: the browser runtime download (up to 240 s) or a second launch with a second chat.
                    limit = 600
                if journey.vault_plan:
                    # Only the multi-chat binding case and the one 15-minute approval wait (AC-6) go beyond.
                    limit = journeys.VAULT_TIMEOUTS.get(journey.vault_plan, 420)
                local = any(s.get("any") == ["Only on this Mac"] for p in journey.phases for s in p)
                if journey.receiver == {"mode": "local-connectors"} or (local and len(journey.phases) > 1):
                    limit = 240  # Includes the bundled PostgreSQL and Engine startup (once per phase).
                self.assertLessEqual(journey.timeout, limit)

    def test_known_ops_only(self):
        source = (HERE / "driver.swift").read_text()
        for journey in journeys.JOURNEYS:
            for phase in journey.phases:
                for step in phase:
                    self.assertRegex(source, rf'case [^\n]*"{step["op"]}"', step["op"])

    @unittest.skipUnless(os.environ.get("SUBKIT_SOURCE_ROOT"), "product checkout not provided")
    def test_quotes_match_release_sources(self):
        root = Path(os.environ["SUBKIT_SOURCE_ROOT"])
        for journey in journeys.JOURNEYS:
            for path, line, quote in journey.basis:
                with self.subTest(journey=journey.id, line=line):
                    lines = (root / path).read_text().splitlines()
                    window = "\n".join(lines[max(0, line - 4):line + 3])
                    self.assertIn(quote, window, f"{path}:{line}")


class RulesReadbackTest(unittest.TestCase):
    """bug #1811: the Cockpit reads through /cockpit/i/<installation>/api, which the Engine log keeps in the path."""

    API = "/cockpit/i/739b218c-9386-46ce-b272-0e8c5df98f24/api"

    def verdict(self, *rows):
        with tempfile.TemporaryDirectory() as folder:
            log = Path(folder) / "local/default/logs/engine.log"
            log.parent.mkdir(parents=True)
            log.write_text("\n".join(json.dumps({"action": "request.completed", "method": method, "path": path,
                                                 "status": status}) for method, path, status in rows))

            class Ctx:
                profile = Path(folder)

            return journeys.check_rules_table_in_desktop(Ctx())[0]["passed"]

    def test_the_answered_read_through_the_cockpit_passes(self):
        self.assertTrue(self.verdict(("GET", self.API + "/v1/workspace/approval-rules", 200)))

    def test_a_failed_read_another_request_or_no_read_fails(self):
        rules = self.API + "/v1/workspace/approval-rules"
        for rows in ([], [("GET", rules, 500)], [("PUT", rules, 200)], [("GET", rules + "/proposals/1", 200)],
                     [("GET", self.API + "/v1/approval-rules", 200)]):
            with self.subTest(rows=rows):
                self.assertFalse(self.verdict(*rows))


class DriverContentWaitTest(unittest.TestCase):
    def test_bug_1810_a_probe_enables_web_accessibility_again_like_a_wait(self):
        source = (HERE / "driver.swift").read_text()
        for op in ("wait_text", "probe_text"):
            with self.subTest(op):
                body = source.split(f'case "{op}"', 1)[1].split("\n  case ", 1)[0]
                self.assertIn("waitForContent(timeout)", body)
        helper = source.split("func waitForContent(", 1)[1].split("\n}\n", 1)[0]
        self.assertIn("enableAccessibility()", helper)


class DriverTypingTest(unittest.TestCase):
    def test_the_rest_of_a_text_is_typed_only_after_its_first_character_reached_the_field(self):
        source = (HERE / "driver.swift").read_text()
        body = source.split('case "set_field", "clear_field":', 1)[1].split("\n  case ", 1)[0]
        self.assertEqual(body.count("typeText("), 2)
        first, check, rest = (body.index(part) for part in (
            "typeText(first)", "let landed =", "if landed { typeText(String(text.dropFirst())) }"))
        self.assertLess(first, check)
        self.assertLess(check, rest)
        self.assertLess(rest, body.index('method = "ax-value"'))


class RunnerTest(unittest.TestCase):
    def test_classify(self):
        done = {"status": "completed"}
        good = [{"name": "x", "passed": True, "observed": 1}]
        bad = [{"name": "x", "passed": False, "observed": 1}]
        self.assertEqual(run.classify([done], good, None, None)[0], "passed")
        self.assertEqual(run.classify([done], bad, None, None)[0], "failed")
        self.assertEqual(run.classify([done], [], None, None)[0], "inconclusive")
        self.assertEqual(run.classify([{"status": "assertion_failed", "failed_step": {"index": 3, "op": "wait_text"}}], [], None, None)[0], "failed")
        self.assertEqual(run.classify([{"status": "step_failed", "failed_step": {}}], good, None, None)[0], "inconclusive")
        self.assertEqual(run.classify([done], good, "offline", None)[0], "blocked")
        self.assertEqual(run.classify([done], good, None, "timeout")[0], "inconclusive")
        self.assertEqual(run.classify([{"status": "blocked"}], good, None, None)[0], "blocked")

    def test_shards_partition(self):
        ids = list(journeys.by_id())
        shards = [run.select(ids, f"{k}/3", None) for k in (1, 2, 3)]
        self.assertEqual(sorted(sum(shards, [])), sorted(ids))
        self.assertEqual(run.select(ids, None, [ids[2]]), [ids[2]])

    def test_substitute(self):
        step = {"op": "set_field", "text": "{origin}/x", "any": ["{host}"]}
        self.assertEqual(run.substitute(step, {"origin": "http://localhost:1", "host": "localhost:1"}),
                         {"op": "set_field", "text": "http://localhost:1/x", "any": ["localhost:1"]})

    def test_log_window_parsing(self):
        text = ("2026-11-24T22:00:00.000Z INFO app.started {\"a\":1}\n"
                "garbage line\n2026-11-24T21:00:00.000Z INFO app.launch\n2026-11-24T22:00:05.000Z WARN  update.failed x\n"
                "2026-11-24T22:00:06.000Z INFO  app.quit\n")
        rows = run.parse_log_lines(text, "2026-11-24T21:59:59.000Z", "2026-11-24T22:01:00.000Z")
        self.assertEqual([r["event"] for r in rows], ["app.started", "update.failed", "app.quit"])


class SecondReleaseTest(unittest.TestCase):
    """A synthetic newer release: moved lines, one dropped quote, a higher minimum server version."""

    def make_release(self, drop=None, min_server="13.0.0"):
        root = Path(tempfile.mkdtemp())
        files = {}
        for journey in journeys.JOURNEYS:
            for path, _, quote in journey.basis:
                if quote != drop:
                    files.setdefault(path, []).append(quote)
        for path, quotes in files.items():
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / path).write_text("\n" * 17 + "\n".join(quotes) + "\n")
        contract = root / "apps/desktop/src/shared/server-contract.ts"
        contract.parent.mkdir(parents=True, exist_ok=True)
        contract.write_text(f'export const MIN_SERVER_VERSION = "{min_server}";\n')
        return root

    def test_moved_lines_still_match_and_min_server_is_read(self):
        result = expectations.check(self.make_release())
        self.assertEqual(result["skip"], {})
        self.assertEqual(result["min_server"], "13.0.0")
        first = journeys.JOURNEYS[0]
        self.assertGreater(result["lines"][first.id][0][1], 17)

    def test_duplicate_text_uses_cited_line_and_tracks_a_moved_quote(self):
        journey = journeys.by_id()["desktop-connect-real-server-shows-connected-version"]
        path, line, quote = next(item for item in journey.basis if item[2] == "Version {version}")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / path
            source.parent.mkdir(parents=True)
            source.write_text(quote + "\n" * (line - 1) + quote)
            self.assertIn([path, line], expectations.check(root)["lines"][journey.id])
            source.write_text("\n" + quote)
            self.assertIn([path, 2], expectations.check(root)["lines"][journey.id])

    def test_dropped_quote_skips_only_the_journeys_that_cite_it(self):
        quote = "This invitation was already used"
        result = expectations.check(self.make_release(drop=quote))
        citing = {j.id for j in journeys.JOURNEYS if any(q == quote for _, _, q in j.basis)}
        self.assertEqual(set(result["skip"]), citing)
        self.assertTrue(all(r.startswith("skipped:") for r in result["skip"].values()))

    def test_update_journey_is_skipped_without_a_newer_release(self):
        journey = next(j for j in journeys.JOURNEYS if j.update_from_previous)
        saved = os.environ.pop("QA_UPDATE_FROM_RELEASE", None)
        try:
            self.assertIn("no newer release", run.skip_reason(journey, {}))
            os.environ["QA_UPDATE_FROM_RELEASE"] = json.dumps({"tag": "v12.1.6", "version": "12.1.6"})
            self.assertIsNone(run.skip_reason(journey, {}))
        finally:
            os.environ.pop("QA_UPDATE_FROM_RELEASE", None)
            if saved is not None:
                os.environ["QA_UPDATE_FROM_RELEASE"] = saved

    def test_signin_journey_is_skipped_without_the_fixture(self):
        journey = next(j for j in journeys.JOURNEYS if j.signin_fixture)
        saved = {k: os.environ.pop(k, None) for k in ("QA_SIGNIN_ORIGIN", "QA_SIGNIN_IDP_ORIGIN",
                                                      "QA_SIGNIN_ENGINE_LOG", "QA_SIGNIN_DRIVER")}
        try:
            self.assertIn("sign-in fixture did not start", run.skip_reason(journey, {}))
            self.assertLessEqual(journey.timeout, 420)
        finally:
            for key, value in saved.items():
                if value is not None:
                    os.environ[key] = value

    def test_version_order(self):
        self.assertLess(run.version_tuple("12.1.6"), run.version_tuple("13.0.0"))
        self.assertLess(run.version_tuple("12.1.0"), run.version_tuple("12.1.6"))

    def test_release_retests_classify_against_the_catalog_and_pending_baseline(self):
        reviews = Path(tempfile.mkdtemp()) / "reviews.json"
        reviews.write_text(json.dumps({"product": {"tag": "v14.0.0"}, "qa_owned_reviewed_cases": [
            {"id": "a", "release_tag": "v14.0.0", "execution_proof": {"result": "passed"}}],
            "retest_pending": [
                {"id": "b", "previous_release": "v13.0.1", "previous_result": "failed", "issue_url": "https://x/1"},
                {"id": "c", "previous_release": "v13.0.1", "previous_result": "passed"}]}))
        saved = ledger.REVIEWS
        ledger.REVIEWS = reviews
        try:
            rows = ledger.release_retests([{"id": "a", "status": "failed"}, {"id": "b", "status": "passed"},
                                           {"id": "c", "status": "passed"}, {"id": "new", "status": "passed"}],
                                          {"tag": "v14.0.0"})
        finally:
            ledger.REVIEWS = saved
        outcomes = {row["id"]: row["outcome"] for row in rows["retests"]}
        self.assertEqual(outcomes, {"a": "regression_candidate", "b": "fix_candidate", "c": "still_passing"})
        self.assertFalse(rows["counts_toward_target"])

    def test_reserve_is_retest_only_on_a_second_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "run"
            reviews = Path(tmp) / "reviews.json"
            reviews.write_text(json.dumps({"product": {"tag": "v14.0.0"}}))
            with patch.object(ledger, "REVIEWS", reviews), patch.object(ledger, "budget") as budget:
                decision = ledger.reserve(folder, {"tag": "v99.0.0", "product_commit": "c" * 40, "release_id": 1})
                budget.assert_not_called()
            self.assertEqual(decision["mode"], "release_retest")
            self.assertFalse((folder / "reservation.json").exists())

    def test_reserve_includes_carried_forward_cases_without_free_budget(self):
        fresh, carried, elsewhere, *remaining = [j.id for j in ledger.catalog.JOURNEYS]
        blocked = {*GrantDialogReworkTest.DEVICE, "desktop-vault-pay-injection-model-behaviour"}
        self.assertTrue(blocked.issubset(remaining))
        eligible = [case for case in remaining if case not in blocked]
        release = {"tag": "v14.0.0", "product_commit": "c" * 40, "release_id": 1}
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            coverage = root / "qa/coverage"
            coverage.mkdir(parents=True)
            (coverage / "release-pin.json").write_text(json.dumps({"tag": release["tag"], "desktop": True}))
            reviews = root / "reviews.json"
            reviews.write_text(json.dumps({"product": {"tag": release["tag"]}, "qa_owned_reviewed_cases": [
                {"id": fresh, "release_tag": release["tag"]},
                {"id": carried, "release_tag": "v13.0.1", "carried_forward": {"from": "v13.0.1"}}]}))
            # The external policy supplies an allowance independently of the reported free budget.
            for name, free, allowance, open_ids, expected in [
                ("floor", 0, len(remaining) + 1, {elsewhere: ["other"]}, eligible + [carried]),
                ("open", 1, len(remaining) + 1, {}, [elsewhere, *eligible, carried]),
                ("one", 1, 1, {}, [elsewhere, carried]),
                ("zero", 0, 0, {}, [carried]),
            ]:
                state = {"computed_at": "now", "free_budget": free, "open_reservations": open_ids}
                folder = root / name
                with (self.subTest(name=name), patch.object(ledger, "ROOT", root),
                      patch.object(ledger, "REVIEWS", reviews), patch.object(ledger, "budget", return_value=state),
                      patch.object(ledger, "budget_allowance", return_value=allowance) as policy):
                    decision = ledger.reserve(folder, release)
                    policy.assert_called_once_with(state)
                    goals = json.loads((folder / "reservation.json").read_text())["goals"]
                    self.assertCountEqual(goals, expected)
                    self.assertNotIn(fresh, goals)
                    self.assertEqual(decision["carried_forward_retests"], 1)
                    self.assertEqual(decision["new_journeys"], len(eligible) + 1)
                    self.assertEqual(decision["reserved"], len(expected))


class UpdateAlertTest(unittest.TestCase):
    """An app older than the newest release shows a modal "Update ready" alert; only the update
    journeys may see it, every other journey has the driver press "Later" as a harness action."""

    def test_only_update_journeys_keep_the_update_alert(self):
        update = [j for j in journeys.JOURNEYS if j.update_from_previous]
        self.assertTrue(update)
        for journey in journeys.JOURNEYS:
            env = run.driver_env(journey)
            self.assertEqual(env.get("QA_DISMISS_UPDATE_ALERT") == "1", not journey.update_from_previous, journey.id)

    def test_inherited_dismissal_never_reaches_an_update_journey(self):
        update = next(j for j in journeys.JOURNEYS if j.update_from_previous)
        os.environ["QA_DISMISS_UPDATE_ALERT"] = "1"
        try:
            self.assertNotIn("QA_DISMISS_UPDATE_ALERT", run.driver_env(update))
        finally:
            del os.environ["QA_DISMISS_UPDATE_ALERT"]

    def test_driver_dismisses_the_alert_and_logs_it_as_a_harness_action(self):
        source = (HERE / "driver.swift").read_text()
        self.assertIn('"Update ready", "Update bereit"', source)
        self.assertIn('"Later", "Später"', source)
        self.assertIn('"dismiss_update_ready_alert"', source)
        self.assertIn('payload["harness_actions"]', source)

    @unittest.skipUnless(sys.platform == "darwin" and shutil.which("swiftc"), "needs swiftc with AppKit (macOS)")
    def test_driver_self_test_recognizes_the_alert(self):
        out = Path(tempfile.mkdtemp()) / "driver"
        subprocess.run(["swiftc", str(HERE / "driver.swift"), "-o", str(out)], check=True, capture_output=True,
                       timeout=600)
        result = subprocess.run([str(out), "--self-test"], capture_output=True, text=True, check=True, timeout=60)
        self.assertEqual(json.loads(result.stdout), {"status": "passed", "checks": 24})


class ReceiverTest(unittest.TestCase):
    def serve(self, mode, fixture=None):
        folder = Path(tempfile.mkdtemp())
        server = receiver.serve(mode, folder / "journal.jsonl", folder / "port", fixture=fixture)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_address[1]}", folder / "journal.jsonl"

    def fetch(self, url, body=None):
        request = urllib.request.Request(url, data=body, method="POST" if body else "GET",
                                         headers={"content-type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    def test_fixture_and_journal(self):
        fixture = {"descriptor": journeys.descriptor(version="12.0.0"),
                   "invite": {"status": 410, "body": {"code": "invite_expired"}}}
        base, journal = self.serve("fixture", fixture)
        status, body = self.fetch(base + journeys.DESCRIPTOR)
        self.assertEqual((status, json.loads(body)["version"]), (200, "12.0.0"))
        status, _ = self.fetch(base + journeys.INVITE_PREVIEW, b'{"token":"x"}')
        self.assertEqual(status, 410)
        self.fetch(base + journeys.LOGIN_START + "?code_challenge=SECRET&code_challenge_method=S256&redirect_uri=subkit%3A%2F%2Fcallback")
        rows = receiver.read_journal(journal)
        self.assertEqual([r["status"] for r in rows], [200, 410, 200])
        self.assertEqual(rows[1]["code"], "invite_expired")
        self.assertEqual(rows[2]["query"]["code_challenge_method"], "S256")
        self.assertIn("code_challenge", rows[2]["query"]["keys"])
        self.assertNotIn("SECRET", json.dumps(rows))
        self.assertTrue(rows[0]["at"].endswith("Z"))

    def test_not_subkit_and_silent(self):
        base, journal = self.serve("not-subkit")
        self.assertEqual(self.fetch(base + journeys.DESCRIPTOR)[0], 404)
        self.assertEqual(receiver.read_journal(journal)[0]["status"], 404)


class GrantDialogReworkTest(unittest.TestCase):
    DEVICE = ("desktop-device-step-refused-after-folder-removed", "desktop-stop-ends-device-run-later-steps-not-run")

    def test_only_the_device_journeys_are_blocked_and_take_no_reservation(self):
        self.assertEqual({j.id for j in journeys.JOURNEYS if j.blocked}, set(self.DEVICE))
        for case in self.DEVICE:
            with self.subTest(case):
                journey = journeys.by_id()[case]
                self.assertEqual(journey.blocked, journeys.GRANT_DIALOG_REWORK)
                self.assertTrue(ledger.blocked_now(journey, {}, None))
                receipt = run.blocked_receipt(journey, {"reason": journey.blocked, "source": "journey_blocked"})
                self.assertEqual((receipt["status"], receipt["reason"]), ("blocked", journeys.GRANT_DIALOG_REWORK))
                self.assertNotIn(receipt["status"], ledger.ADMITTABLE)

    def test_no_journey_drives_the_removed_review_dialog(self):
        for journey in journeys.JOURNEYS:
            steps = json.dumps(journey.phases)
            for label in ("Activate this version and allow runs", "Save and allow runs"):
                self.assertNotIn(label, steps, journey.id)


if __name__ == "__main__":
    unittest.main()
