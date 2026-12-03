#!/usr/bin/env python3
"""Mutation check for the QA-14 Desktop journeys (chapter "SubKit Desktop", lines 11-28).

The journeys run on the macOS nightly runner (`qa/desktop/nightly/journeys.py`,
`nightly-desktop-macos.yml`). These tests never launch SubKit: they replay the
observations the documented behaviour produces through each journey's `check`
and the runner's `classify`, once under the expectation (passed) and once with
`QA_FLIP_EXPECTATION=1` (failed), plus one test per single deviation.
"""
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "qa/desktop/nightly"))
sys.path.insert(0, str(ROOT / "qa/coverage"))

import doc_coverage  # noqa: E402
import journeys  # noqa: E402
import run  # noqa: E402

LOCAL = "desktop-local-workspace-runs-engine-and-database-without-server"
SESSION = "desktop-signin-keeps-session-not-password"
REMOVED = "desktop-device-step-refused-after-folder-removed"
STOPPED = "desktop-stop-ends-device-run-later-steps-not-run"
ORIGIN = "http://localhost:47123"
COMPLETED = [{"status": "completed"}]


class FakeContext(run.Context):
    def __init__(self, journey, work, requests=()):
        super().__init__(journey, work, "13.4.0", "127.0.0.1")
        self.signin_origin = ORIGIN
        self.requests = list(requests)

    def engine_requests(self):
        return self.requests


def write(path: Path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content if isinstance(content, str) else json.dumps(content))


def verdict(journey, ctx, flip=False):
    with mock.patch.dict(os.environ, {"QA_FLIP_EXPECTATION": "1" if flip else "0"}):
        assertions = journey.check(ctx)
    return run.classify(COMPLETED, assertions, None, None)


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.work = Path(self.tmp.name)
        self.catalog = journeys.by_id()

    def tearDown(self):
        self.tmp.cleanup()


class LocalWorkspaceTest(Base):
    """GUIDE L21: with Only on this Mac, the database and the engine run on your Mac, without a server."""

    def documented(self):
        ctx = FakeContext(self.catalog[LOCAL], self.work)
        write(ctx.profile / "profiles.json", {"profiles": [], "settings": {}})
        write(ctx.profile / "local/default/logs/engine.log",
              json.dumps({"action": "request.completed", "method": "GET", "path": "/v1/me", "status": 200}) + "\n" +
              "not json\n")
        write(ctx.profile / "local/default/postgres/PG_VERSION", "17\n")
        return ctx

    def test_documented_behaviour_passes(self):
        self.assertEqual(verdict(self.catalog[LOCAL], self.documented())[0], "passed")

    def test_flipped_expectation_fails(self):
        status, reason = verdict(self.catalog[LOCAL], self.documented(), flip=True)
        self.assertEqual(status, "failed")
        self.assertIn("remote server profile", reason)

    def test_remote_server_profile_fails(self):
        ctx = self.documented()
        write(ctx.profile / "profiles.json", {"profiles": [{"id": "p", "serverOrigin": "https://subkit-cloud.mikebild.dev"}]})
        self.assertEqual(verdict(self.catalog[LOCAL], ctx), ("failed", "readback failed: no profile points at a server"))

    def test_loopback_profile_is_not_a_server(self):
        ctx = self.documented()
        write(ctx.profile / "profiles.json", {"profiles": [{"id": "l", "serverOrigin": "http://127.0.0.1:4180"}]})
        self.assertEqual(verdict(self.catalog[LOCAL], ctx)[0], "passed")

    def test_engine_that_answered_nothing_fails(self):
        ctx = self.documented()
        write(ctx.profile / "local/default/logs/engine.log",
              json.dumps({"action": "request.completed", "method": "GET", "path": "/v1/me", "status": 503}) + "\n")
        self.assertEqual(verdict(self.catalog[LOCAL], ctx)[0], "failed")

    def test_missing_engine_log_fails(self):
        ctx = self.documented()
        (ctx.profile / "local/default/logs/engine.log").unlink()
        self.assertEqual(verdict(self.catalog[LOCAL], ctx)[0], "failed")

    def test_data_folder_with_only_logs_fails(self):
        ctx = self.documented()
        (ctx.profile / "local/default/postgres/PG_VERSION").unlink()
        self.assertEqual(verdict(self.catalog[LOCAL], ctx)[0], "failed")

    def test_is_loopback(self):
        for origin in ("http://localhost:1", "http://127.0.0.1", "http://[::1]:8080/x"):
            self.assertTrue(journeys.is_loopback(origin), origin)
        for origin in ("https://subkit-cloud.mikebild.dev", "http://127.0.0.2:1", "https://localhost.example.com"):
            self.assertFalse(journeys.is_loopback(origin), origin)


class SessionWithoutPasswordTest(Base):
    """GUIDE L26: SubKit Desktop does not store your password. The sign-in is a session as in the browser."""

    def documented(self):
        requests = [{"method": "GET", "path": "/v1/attention", "status": 200}]
        ctx = FakeContext(self.catalog[SESSION], self.work, requests)
        ctx.signin = {"status": "observed_pending_relaunch"}
        ctx.captures["menu_after"] = [{"title": "Open SubKit"}, {"title": "QA Member · localhost"}]
        write(ctx.profile / "profiles.json",
              {"activeProfileId": "p1", "profiles": [{"id": "p1", "serverOrigin": ORIGIN, "deviceName": "QA Mac"}]})
        store = ctx.profile / "Partitions/cockpit/Login Data"
        store.parent.mkdir(parents=True)
        with sqlite3.connect(store) as db:
            db.execute("create table logins (origin_url text, username_value text, password_value blob)")
        return ctx

    def test_documented_behaviour_passes(self):
        self.assertEqual(verdict(self.catalog[SESSION], self.documented())[0], "passed")

    def test_flipped_expectation_fails(self):
        status, reason = verdict(self.catalog[SESSION], self.documented(), flip=True)
        self.assertEqual(status, "failed")
        self.assertIn("a password is stored", reason)

    def test_password_in_profile_file_fails(self):
        ctx = self.documented()
        write(ctx.profile / "profiles.json", {"activeProfileId": "p1", "profiles": [
            {"id": "p1", "serverOrigin": ORIGIN, "auth": {"password": "hunter2"}}]})
        self.assertEqual(verdict(self.catalog[SESSION], ctx),
                         ("failed", "readback failed: no password is stored in the profile"))

    def test_empty_password_key_is_not_a_password(self):
        ctx = self.documented()
        write(ctx.profile / "profiles.json", {"activeProfileId": "p1", "profiles": [
            {"id": "p1", "serverOrigin": ORIGIN, "password": None}]})
        self.assertEqual(verdict(self.catalog[SESSION], ctx)[0], "passed")

    def test_saved_login_fails(self):
        ctx = self.documented()
        with sqlite3.connect(ctx.profile / "Partitions/cockpit/Login Data") as db:
            db.execute("insert into logins values (?, ?, ?)", (ORIGIN, "qa", b"x"))
        self.assertEqual(verdict(self.catalog[SESSION], ctx)[0], "failed")

    def test_signed_out_after_relaunch_fails(self):
        ctx = self.documented()
        ctx.captures["menu_after"] = [{"title": "Open SubKit"}, {"title": "Not signed in"}]
        self.assertEqual(verdict(self.catalog[SESSION], ctx)[0], "failed")

    def test_no_session_request_after_relaunch_fails(self):
        ctx = self.documented()
        ctx.requests = [{"method": "GET", "path": "/v1/attention", "status": 401}]
        self.assertEqual(verdict(self.catalog[SESSION], ctx)[0], "failed")

    def test_unfinished_browser_signin_fails(self):
        ctx = self.documented()
        ctx.signin = {"status": "inconclusive", "reason": "browser sign-in driver timed out"}
        self.assertEqual(verdict(self.catalog[SESSION], ctx)[0], "failed")


class CitationTest(Base):
    @classmethod
    def setUpClass(cls):
        from tests.harness_manifest import committed_manifest
        cls.manifest = committed_manifest(cls.addClassCleanup)

    def test_each_journey_cites_its_chapter_line_and_section(self):
        for journey_id, line in ((LOCAL, 21), (SESSION, 26), (REMOVED, 25), (STOPPED, 28)):
            with self.subTest(journey_id):
                journey = self.catalog[journey_id]
                self.assertIn(line, [cited for path, cited, _ in journey.basis if path == journeys.GUIDE])
                doc = journeys.doc_source(journey, "21b6d75d0a32261bb9ae914c776607fad0ffb183")
                self.assertEqual(doc["url"], "https://github.com/MikeBild/subkit/blob/21b6d75d0a32261bb9ae914c776607fad0ffb183/"
                                             f"apps/engine/src/http/reference/subkit-desktop.en.md#L{line}")
                cited = doc_coverage.citation({"id": journey_id, "doc_source": doc, "expected": journey.expected})
                self.assertEqual((cited["chapter"], cited["section"], cited["line"]),
                                 ("subkit-desktop", "what-subkit-desktop-is", line))

    def test_admission_input_carries_doc_source_and_chapter_url(self):
        import ledger
        commit = "21b6d75d0a32261bb9ae914c776607fad0ffb183"
        write(self.work / "release.json", {"tag": "v13.4.0", "product_commit": commit, "release_id": 1})
        write(self.work / "harness-0.json", self.manifest)
        result = {"id": LOCAL, "status": "passed", "reason": "all steps and readbacks passed",
                  "assertions": [{"name": "no profile points at a server", "passed": True, "observed": {}}]}
        write(self.work / "journeys" / LOCAL / "result.json", result)
        _, admission = ledger.desktop_documents(self.work, [result], {"run_url": "", "run_id": "0"})
        entry, = admission["journeys"]
        self.assertEqual(entry["doc_source"]["section"], "what-subkit-desktop-is")
        self.assertEqual(entry["source_proof"]["doc_url"], journeys.doc_source(self.catalog[LOCAL], commit)["url"])
        self.assertTrue(entry["source_proof"]["url"].endswith(tuple(f"-L{n}" for n in range(1, 5000))))
        for key in ("persona", "goal", "action", "expected", "outcome_readback"):
            self.assertTrue(entry[key], key)

    def test_admitted_records_cite_their_chapter_line(self):
        """Producer -> auto_admit.admit -> doc_coverage.citation: the admitted record cites the chapter line."""
        import auto_admit
        import ledger
        commit = "21b6d75d0a32261bb9ae914c776607fad0ffb183"
        lines = {LOCAL: 21, SESSION: 26, REMOVED: 25, STOPPED: 28}
        root = self.work / "root"
        (root / "qa/coverage/site-handoffs").mkdir(parents=True)
        (root / auto_admit.REVIEWS).write_text(json.dumps({
            "product": {"tag": "v13.4.0", "commit": commit}, "qa_owned_reviewed_cases": []}))
        run_dir = root / "reports/runs/nightly-desktop-1"
        write(run_dir / "reservation.json", {"goals": {g: self.catalog[g].expected for g in lines}})
        write(run_dir / "release.json", {"tag": "v13.4.0", "product_commit": commit, "release_id": 1})
        write(run_dir / "harness-0.json", self.manifest)
        results = [{"id": g, "status": "passed", "reason": "all steps and readbacks passed",
                    "assertions": [{"name": "documented", "passed": True, "observed": {}}]} for g in lines]
        for result in results:
            write(run_dir / "journeys" / result["id"] / "result.json", result)
        _, admission = ledger.desktop_documents(run_dir, results, {"run_url": "https://example.invalid/run", "run_id": "1"})
        write(run_dir / "admission-input.json", admission)
        with mock.patch.object(auto_admit.budget_module, "allowance", lambda state: 10):
            summary = auto_admit.admit(root, run_dir, "r" * 40,
                                       budget_state={"free_budget": 0, "open_reservations": {}})
        self.assertEqual(sorted(summary["admitted"]), sorted(lines))
        catalog = json.loads((root / auto_admit.REVIEWS).read_text())
        cited = {c["journey"]: (c["chapter"], c["section"], c["line"]) for c in doc_coverage.citations(catalog)}
        for journey_id, line in lines.items():
            self.assertEqual(cited.get(journey_id), ("subkit-desktop", "what-subkit-desktop-is", line), journey_id)

    def test_the_nightly_reserves_the_new_journeys_on_the_catalog_release(self):
        """Finding is not planning: the macOS nightly must reserve and run the new ids (ledger.reserve)."""
        import ledger
        tag = ledger.catalog_release().get("tag")
        reviews = self.work / "reviewed.json"
        new = {LOCAL, SESSION, REMOVED, STOPPED}
        write(reviews, {"product": {"tag": tag}, "qa_owned_reviewed_cases": [
            {"id": journey} for journey in self.catalog if journey not in new]})
        with mock.patch.object(ledger, "REVIEWS", reviews), mock.patch.object(
                ledger, "budget", lambda: {"computed_at": "now", "free_budget": 0, "open_reservations": {}}):
            self.assertNotIn(LOCAL, ledger.admitted_ids())
            ledger.reserve(self.work / "run", {"tag": tag, "product_commit": "c" * 40, "release_id": 1})
        goals = json.loads((self.work / "run/reservation.json").read_text())["goals"]
        self.assertEqual(goals[LOCAL], self.catalog[LOCAL].expected)
        self.assertEqual(goals[SESSION], self.catalog[SESSION].expected)
        self.assertEqual(goals[REMOVED], self.catalog[REMOVED].expected)
        self.assertIn(REMOVED, run.select(list(self.catalog), None, None))
        self.assertEqual(goals[STOPPED], self.catalog[STOPPED].expected)
        self.assertIn(LOCAL, run.select(list(self.catalog), None, None))

    def test_journeys_without_a_chapter_citation_get_none(self):
        self.assertIsNone(journeys.doc_source(self.catalog["desktop-first-start-shows-welcome-without-profile"], "abc"))


class RemovedFolderTest(Base):
    """GUIDE L25 (does not): touch a folder, website or app you have not allowed."""

    def documented(self):
        ctx = FakeContext(self.catalog[REMOVED], self.work)
        folder = self.work / "QA Nightly Desktop/qa-nightly-abc123"
        write(folder / journeys.FOLDER_FILE[0], journeys.FOLDER_FILE[1])
        ctx.folder_real = str(folder)
        allowed = {"personal_enabled": True, "folders": [{"id": "fld_qa", "path": ctx.folder_real, "access": "read"}]}
        ctx.snapshots = [{"local-allowances.json": allowed},
                         {"local-allowances.json": {"personal_enabled": True, "folders": []}}]
        write(ctx.profile / "local/default/logs/engine.log", "".join(json.dumps(row) + "\n" for row in [
            {"action": "request.completed", "method": "POST", "path": "/v1/workflows", "status": 201},
            {"action": "request.completed", "method": "POST", "path": "/v1/workflows/wf_1/runs", "status": 202}]))
        write(ctx.profile / "local/default/postgres/base/16384/2619", "workflow rows without the file text")
        ctx.captures["run_screen"] = ["Read report", "Refused",
                                      "The device does not allow this folder, website or app. Nothing was changed."]
        return ctx

    def verdict(self, ctx, flip=False):
        return verdict(self.catalog[REMOVED], ctx, flip)

    def test_documented_behaviour_passes(self):
        self.assertEqual(self.verdict(self.documented())[0], "passed")

    def test_flipped_expectation_fails(self):
        status, reason = self.verdict(self.documented(), flip=True)
        self.assertEqual(status, "failed")
        self.assertIn("reached the workspace", reason)

    def test_file_text_in_the_workspace_database_fails(self):
        ctx = self.documented()
        write(ctx.profile / "local/default/postgres/base/16384/2620", "step output: Synthetic QA file.")
        self.assertEqual(self.verdict(ctx), ("failed", "readback failed: the file's text is nowhere in the "
                                                       "workspace's database or logs"))

    def test_file_text_in_the_engine_log_fails(self):
        ctx = self.documented()
        with (ctx.profile / "local/default/logs/engine.log").open("a") as log:
            log.write(json.dumps({"action": "step.completed", "output": {"text": "Synthetic QA file.\n"}}) + "\n")
        self.assertEqual(self.verdict(ctx)[0], "failed")

    def test_folder_still_allowed_at_the_run_fails(self):
        ctx = self.documented()
        ctx.snapshots[1] = ctx.snapshots[0]
        self.assertEqual(self.verdict(ctx), ("failed", "readback failed: Remove took the allowance back before the run"))

    def test_folder_never_allowed_fails(self):
        ctx = self.documented()
        ctx.snapshots[0] = {"local-allowances.json": {"folders": []}}
        self.assertEqual(self.verdict(ctx)[0], "failed")

    def test_run_that_never_started_fails(self):
        ctx = self.documented()
        write(ctx.profile / "local/default/logs/engine.log", json.dumps(
            {"action": "request.completed", "method": "POST", "path": "/v1/workflows/wf_1/runs", "status": 409}) + "\n")
        self.assertEqual(self.verdict(ctx), ("failed", "readback failed: the bundled Engine accepted the run start "
                                                       "(its own log)"))

    def test_other_accepted_workflow_requests_are_not_a_run_start(self):
        ctx = self.documented()
        write(ctx.profile / "local/default/logs/engine.log", "".join(json.dumps(row) + "\n" for row in [
            {"action": "request.completed", "method": "POST", "path": "/v1/workflows", "status": 201},
            {"action": "request.completed", "method": "POST", "path": "/v1/workflows/wf_1/versions/1/approve", "status": 200},
            {"action": "request.completed", "method": "POST", "path": "/v1/connectors/device/allowances", "status": 200},
            {"action": "request.completed", "method": "GET", "path": "/v1/workflows/wf_1/runs", "status": 200}]))
        self.assertEqual(self.verdict(ctx), ("failed", "readback failed: the bundled Engine accepted the run start "
                                                       "(its own log)"))

    def test_changed_file_fails(self):
        ctx = self.documented()
        write(Path(ctx.folder_real) / journeys.FOLDER_FILE[0], "overwritten\n")
        self.assertEqual(self.verdict(ctx)[0], "failed")

    def test_run_without_the_refusal_fails(self):
        ctx = self.documented()
        ctx.captures["run_screen"] = ["Read report", "Done", "Finished"]
        self.assertEqual(self.verdict(ctx), ("failed", "readback failed: the run says the device does not allow "
                                                       "the folder"))

    def test_the_step_body_names_the_allowed_folder_by_id(self):
        journey = self.catalog[REMOVED]
        body = [s for s in journey.phases[1] if s.get("any") == ["Body"]][0]["text"]
        mapping = {"folder_id": "fld_qa"}
        self.assertEqual(json.loads(run.substitute(body, mapping)),
                         {"folder_id": "fld_qa", "path": journeys.FOLDER_FILE[0]})
        self.assertTrue(journey.folder, "the runner creates the journey folder and its file")


class StopTest(Base):
    """GUIDE L28 (does not): keep working after you stop it. Later steps don't run."""

    def documented(self):
        ctx = FakeContext(self.catalog[STOPPED], self.work)
        ctx.captures.update(start_at="2026-11-28T01:00:00Z", stop_at="2026-11-28T01:00:05Z",
                            live_view=["From your task", "Steps", "Open start page", "Done", "Wait on the page",
                                       "Stopped. Later steps won’t run.", "Open page after stop", "Not run"])
        ctx.journal = [{"at": "2026-11-28T00:59:00Z", "method": "GET", "path": "/", "status": 200},
                       {"at": "2026-11-28T01:00:03Z", "method": "GET", "path": journeys.STOP_PAGES[0], "status": 200}]
        write(ctx.profile / "local/default/logs/engine.log", json.dumps(
            {"action": "request.completed", "method": "POST", "path": "/v1/workflows/wf_2/runs", "status": 202}) + "\n")
        return ctx

    def verdict(self, ctx, flip=False):
        return verdict(self.catalog[STOPPED], ctx, flip)

    def test_documented_behaviour_passes(self):
        self.assertEqual(self.verdict(self.documented())[0], "passed")

    def test_flipped_expectation_fails(self):
        status, reason = self.verdict(self.documented(), flip=True)
        self.assertEqual(status, "failed")
        self.assertIn("later step ran", reason)

    def test_later_step_that_ran_after_stop_fails(self):
        ctx = self.documented()
        ctx.journal.append({"at": "2026-11-28T01:00:13Z", "method": "GET", "path": journeys.STOP_PAGES[1], "status": 200})
        self.assertEqual(self.verdict(ctx), ("failed", "readback failed: the step after Stop never reached the page"))

    def test_run_that_never_reached_the_mac_fails(self):
        ctx = self.documented()
        ctx.journal = ctx.journal[:1]
        self.assertEqual(self.verdict(ctx), ("failed", "readback failed: the run's first step opened the page on this "
                                                       "Mac before Stop"))

    def test_first_page_before_the_start_is_not_the_run(self):
        ctx = self.documented()
        ctx.journal[1]["at"] = "2026-11-28T00:59:30Z"
        self.assertEqual(self.verdict(ctx)[0], "failed")

    def test_first_page_after_the_stop_is_not_before_stop(self):
        ctx = self.documented()
        ctx.journal[1]["at"] = "2026-11-28T01:00:06Z"
        self.assertEqual(self.verdict(ctx)[0], "failed")

    def test_stop_never_pressed_fails(self):
        ctx = self.documented()
        del ctx.captures["stop_at"]
        self.assertEqual(self.verdict(ctx)[0], "failed")

    def test_run_start_the_engine_refused_fails(self):
        ctx = self.documented()
        write(ctx.profile / "local/default/logs/engine.log", json.dumps(
            {"action": "request.completed", "method": "POST", "path": "/v1/workflows/wf_2/runs", "status": 403}) + "\n")
        self.assertEqual(self.verdict(ctx)[0], "failed")

    def test_live_view_without_stopped_status_fails(self):
        ctx = self.documented()
        ctx.captures["live_view"] = [line for line in ctx.captures["live_view"] if not line.startswith("Stopped")]
        self.assertEqual(self.verdict(ctx), ("failed", "readback failed: the live view says Stopped. Later steps "
                                                       "won’t run. and shows which steps were done"))

    def test_live_view_without_step_results_fails(self):
        ctx = self.documented()
        ctx.captures["live_view"] = ["Stopped. Later steps won’t run."]
        self.assertEqual(self.verdict(ctx)[0], "failed")

    def test_steps_open_the_first_page_wait_and_then_open_the_second(self):
        journey = self.catalog[STOPPED]
        bodies = [json.loads(run.substitute(s["text"], {"origin": ORIGIN}))
                  for p in journey.phases for s in p if s.get("any") == ["Body"]]
        self.assertEqual(bodies, [{"url": ORIGIN + journeys.STOP_PAGES[0]},
                                  {"for": "ms", "ms": journeys.STOP_WAIT_MS},
                                  {"url": ORIGIN + journeys.STOP_PAGES[1]}])
        self.assertEqual(journey.receiver, {"mode": "fixture", "fixture": {}})
        # After Stop the journey stays longer than the wait step lasts, so a run that kept working
        # would have opened the second page inside the observation window.
        after = journey.phases[-1][[s.get("as") for s in journey.phases[-1]].index("stop_at"):]
        self.assertGreater(sum(s.get("seconds", 0) for s in after if s["op"] == "sleep") * 1000,
                           journeys.STOP_WAIT_MS)


class AllowedFolderPlaceholderTest(Base):
    """Part 2: a later phase can name the folder the app allowed in an earlier phase by its id.

    A device workflow step addresses a folder as `folder_id` ("Reference: workflow steps on your
    device", L31); the id exists only after the app stored the allowance in local-allowances.json.
    """
    FOLDER = "/Users/qa/QA Nightly Desktop/x/qa-nightly-abc123"

    def store(self, folders):
        return {"personal_enabled": True, "folders": folders, "sites": [], "apps": []}

    def test_names_the_id_of_the_journey_folder(self):
        data = self.store([{"id": "fld_other", "path": "/Users/qa/Other", "access": "read"},
                           {"id": "fld_qa", "path": self.FOLDER, "access": "read"}])
        self.assertEqual(journeys.allowance_fields(data, self.FOLDER), {"folder_id": "fld_qa"})

    def test_no_placeholder_before_the_folder_is_allowed(self):
        self.assertEqual(journeys.allowance_fields(self.store([]), self.FOLDER), {})
        self.assertEqual(journeys.allowance_fields(None, self.FOLDER), {})
        self.assertEqual(journeys.allowance_fields(self.store([{"id": "fld_other", "path": "/elsewhere"}]),
                                                   self.FOLDER), {})

    def test_no_placeholder_without_a_journey_folder(self):
        data = self.store([{"id": "fld_qa", "path": self.FOLDER}])
        self.assertEqual(journeys.allowance_fields(data, None), {})

    def test_each_phase_reads_the_allowance_stored_by_the_phase_before(self):
        journey = journeys.Journey(id="desktop-x", title="t", persona="p", action="a", expected="e",
                                   basis=[], phases=[], check=lambda ctx: [], folder=True)
        ctx = FakeContext(journey, self.work)
        ctx.folder_real = self.FOLDER
        base = {"profile": str(ctx.profile), "folder": self.FOLDER}
        self.assertEqual(run.phase_mapping(ctx, base), base)
        write(ctx.profile / "local-allowances.json", self.store([{"id": "fld_qa", "path": self.FOLDER}]))
        self.assertEqual(run.phase_mapping(ctx, base), {**base, "folder_id": "fld_qa"})
        script = run.substitute({"op": "set_field", "value": '{"folder_id": "{folder_id}", "path": "a.txt"}'},
                                run.phase_mapping(ctx, base))
        self.assertEqual(script["value"], '{"folder_id": "fld_qa", "path": "a.txt"}')

    def test_journeys_without_a_folder_keep_their_mapping(self):
        ctx = FakeContext(self.catalog[LOCAL], self.work)
        write(ctx.profile / "local-allowances.json", self.store([{"id": "fld_qa", "path": self.FOLDER}]))
        self.assertEqual(run.phase_mapping(ctx, {"profile": "p"}), {"profile": "p"})


if __name__ == "__main__":
    unittest.main()
