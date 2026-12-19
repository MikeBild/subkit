"""Offline release-selection and persistence controls. No installed app required."""
import json
import plistlib
import tempfile
import os
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import journeys
import run
import update_source as source


def row(n):
    return dict(id=n, tag_name=f"v1.0.{n}", draft=False, prerelease=False, published_at=f"2026-01-0{n}T00:00:00Z")


class UpdateTest(unittest.TestCase):
    target = dict(subject="release", release_id=4, tag="v1.0.4", version="1.0.4", published_at=row(4)["published_at"])

    def test_select_latest_eligible_predecessor(self):
        releases = [row(4), dict(row(3), prerelease=True), row(2), row(1), dict(row(3), draft=True), row(5)]
        self.assertEqual(source.previous(self.target, row(4), releases), row(2))
        self.assertIsNone(source.previous(self.target, row(5), releases))
        self.assertIsNone(source.previous(self.target, row(4), [row(4)]))

    def test_source_is_checked_at_predecessor_and_drift_skips(self):
        older = row(3)
        meta = dict(tag="v1.0.3", version="1.0.3", release_id=3, published_at=older["published_at"],
                    artifact_scope="native-macos", product_commit="a"*40, asset_digests={source.DMG:"sha256:"+"b"*64})
        def api(path):
            return row(4) if path == "releases/latest" else [row(4), older]

        def copy_at(commit):
            self.assertEqual(commit, meta["product_commit"])
            return ('"updates.ready.body": {de: "x", en: "' + source.DIALOG + '"},\n'
                    '"updates.restart": {de: "x", en: "Restart now"},\n'
                    '"updates.later": {de: "x", en: "Later"},')

        for key in ("updates.ready.body", "updates.restart", "updates.later"):
            other = copy_at(meta["product_commit"]).replace(key, "permissions.later")
            self.assertIsNone(source.matching_prompt(other))
        self.assertEqual(source.resolve(self.target, api, lambda _:meta, copy_at), {**meta, "update_prompt": "dialog"})
        self.assertIsNone(source.resolve(self.target, api, lambda _:meta, lambda _: "other wording"))
        self.assertIsNone(source.resolve(self.target, lambda _: row(5), None, None))
        with self.assertRaises(ValueError):
            source.resolve(self.target, api, lambda _:dict(meta, release_id=8), copy_at)

    def test_predecessor_without_dialog_keeps_the_journey_and_drops_only_its_dialog_steps(self):
        phases = journeys.by_id()[source.CASE].phases
        self.assertEqual(source.steps_for(phases, "dialog"), phases)
        kept = source.steps_for(phases, "settings")
        self.assertNotIn("Later", json.dumps(kept))
        self.assertNotIn(source.DIALOG, json.dumps(kept))
        self.assertIn("Restart now", json.dumps(kept))
        self.assertEqual(kept[0][0]["op"], "attach")
        self.assertEqual(kept[0][1], journeys.WELCOME)

    def test_source_copy_of_this_checkout_offers_the_restart_without_a_dialog(self):
        copy = (source.ROOT / "apps/desktop/src/shared/i18n.ts").read_text()
        self.assertEqual(source.matching_prompt(copy), "settings")

    def test_no_automatic_resolution_on_workstation(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(source.hosted_update())

    def test_suite_adapter_environment_identifies_hosted_mac_only(self):
        # executeSuite strips GITHUB_ACTIONS and also sets QA_EXECUTION_HOST on local runs.
        hosted = dict(QA_EXECUTION_HOST="github-actions-journeys", RUNNER_ENVIRONMENT="github-hosted",
                      RUNNER_OS="macOS", QA_RELEASE="{}")
        with patch.dict(os.environ, hosted, clear=True):
            self.assertTrue(source.hosted_update())
        for override in (dict(RUNNER_ENVIRONMENT="self-hosted"), dict(RUNNER_OS="Linux"),
                         dict(QA_EXECUTION_HOST=""), dict(QA_RELEASE=""), dict(RUNNER_ENVIRONMENT="")):
            with self.subTest(override=override), patch.dict(os.environ, {**hosted, **override}, clear=True):
                self.assertFalse(source.hosted_update())

    def test_budget_includes_discovery_and_reserves_teardown(self):
        with patch.object(source.time, "time", return_value=100), patch.object(source.subprocess, "run") as call:
            with self.assertRaises(TimeoutError):
                source.prepare(130)
            call.assert_not_called()
            call.side_effect = source.subprocess.CalledProcessError(1, "resolve-native")
            with self.assertRaises(source.subprocess.CalledProcessError):
                source.prepare(155)
            self.assertEqual(call.call_args.kwargs["timeout"], 25)

    def test_failed_preparation_replaces_stale_evidence_and_timeout_allows_next_case(self):
        second = "desktop-check-for-updates-reports-latest-version"
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            app = root / "Example.app" / "Contents"
            app.mkdir(parents=True)
            (app / "Info.plist").write_bytes(plistlib.dumps(dict(CFBundleShortVersionString="1.0.4",
                                                                 CFBundleExecutable="Example")))
            receipt = root / "evidence" / "nightly" / source.CASE / "result.json"
            receipt.parent.mkdir(parents=True)
            receipt.write_text('{"status":"passed"}')
            env = dict(QA_RUNTIME=tmp, QA_VERSION="1.0.4", QA_SKIP_JOURNEYS="{}", QA_RELEASE="{}",
                       QA_EXECUTION_HOST="github-actions-journeys", RUNNER_ENVIRONMENT="github-hosted", RUNNER_OS="macOS")

            def send(result):
                self.assertEqual(json.loads(receipt.read_text()), result)
                self.assertEqual(result["status"], "inconclusive")
                raise run.subprocess.TimeoutExpired("report", 60)

            with (patch.dict(os.environ, env, clear=True), patch.object(sys, "argv", ["run.py", "--only", source.CASE, second]),
                  patch.object(run.subprocess, "run", return_value=SimpleNamespace(stdout="{}", returncode=0)),
                  patch.object(run, "select", return_value=[source.CASE, second]),
                  patch.object(run, "lan_address", return_value=""), patch.object(run, "spec_result", side_effect=send) as report,
                  patch.object(source, "prepare", side_effect=TimeoutError),
                  patch.object(run, "run_journey", return_value=dict(id=second, status="not_run", reason="control")) as execute):
                run.main()
                report.assert_called_once()
                execute.assert_called_once()
                self.assertEqual(execute.call_args.args[0].id, second)

    def test_relaunch_waits_for_onboarding_before_reading_exact_footer(self):
        journey = journeys.by_id()[source.CASE]
        phase = run.substitute(journey.phases[1], {"version": "14.12.1"})
        self.assertEqual(phase[0]["op"], "attach")
        self.assertEqual(phase[1], {**journeys.WELCOME, "op": "probe_text", "as": "welcome_after_update"})
        self.assertEqual(phase[2]["as"], "new_version_shown")
        self.assertEqual(phase[2]["any"], ["SubKit Desktop 14.12.1"])
        self.assertFalse(phase[2]["contains"])
        self.assertIn(source.DIALOG, journey.expected)

    def test_readback_requires_distinct_versions_prompt_and_preserved_settings(self):
        update = dict(version_before="1.0.3", from_version="1.0.3", version_after="1.0.4", codesign_ok=True)
        log = [{"event": "update.available"}, {"event": "update.prompt"}]
        for field in ("control", "version_before", "from_version", "version_after", "codesign_ok",
                      "quiet", "local", "new_version_shown", "update.available", "update.prompt", "same"):
            with self.subTest(field=field):
                proof = {k:v for k,v in update.items() if k != field}
                if field == "same":
                    proof.update(version_before="1.0.4", from_version="1.0.4")
                ctx = SimpleNamespace(update=proof, version="1.0.4", captures={"new_version_shown":field!="new_version_shown"},
                                      app_log=[e for e in log if e["event"] != field],
                                      read_json=lambda name: {"settings":{"quietHours":{"enabled":field!="quiet"}},
                                                              "personal_enabled":field!="local"})
                self.assertEqual(all(a["passed"] for a in journeys.check_update(ctx)), field=="control")
