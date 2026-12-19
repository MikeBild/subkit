import json
"""QA-1: reject lost edits, stale language selection and ineffective restoration."""
import unittest
from types import SimpleNamespace
import journeys
import run


class InputPreferencesTest(unittest.TestCase):
    def test_ac3_outer_preflight_distinguishes_guards_and_success(self):
        import hashlib
        import os
        import plistlib
        import tempfile
        from pathlib import Path
        from unittest.mock import patch
        import local

        for signature, actual, expected_exit in ((1, "14.11.2", 77),
                (0, "14.11.3", 77), (0, 14, 77), (1, "14.11.3", 77),
                (0, "14.11.2", 0)):
            with self.subTest(signature=signature, actual=actual), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                app = root / "SubKit.app"
                (app / "Contents").mkdir(parents=True)
                (app / "Contents/Info.plist").write_bytes(plistlib.dumps({
                    "CFBundleShortVersionString": actual}))
                dmg = b"signed fixture"
                (root / "subkit-desktop-mac-arm64.dmg").write_bytes(dmg)
                release = {"version": "14.11.2", "tag": "v14.11.2",
                    "product_commit": "a" * 40, "asset_digests": {
                        "subkit-desktop-mac-arm64.dmg": hashlib.sha256(dmg).hexdigest()}}
                calls = []
                def process(command, **kwargs):
                    calls.append(command)
                    return SimpleNamespace(returncode=signature if command[0] == "/usr/bin/codesign" else 0)
                with patch.dict(os.environ, QA_RUNTIME=tmp, QA_RELEASE=json.dumps(release)), \
                     patch.object(local.platform, "system", return_value="Darwin"), \
                     patch.object(local.platform, "machine", return_value="arm64"), \
                     patch.object(local.subprocess, "run", side_effect=process), \
                     patch.object(local.sys, "argv", ["local.py", "--only", "desktop-language-persists"]):
                    self.assertEqual(local.main(runtime_override=root), expected_exit)
                path = root / "evidence/desktop-outer-preflight.json"
                self.assertTrue(path.exists(), "outer operands must survive either guard")
                self.assertEqual(json.loads(path.read_text()), {
                    "signature": {"status": "passed" if signature == 0 else "failed", "exit_code": signature},
                    "expected_version": "14.11.2",
                    "plist_version_repr": repr(actual), "plist_version_type": type(actual).__name__,
                    "version_matches": actual == "14.11.2", "bundle_basename": "SubKit.app",
                    "selected_cases": ["desktop-language-persists"]})
                self.assertNotIn(tmp, path.read_text())
                self.assertEqual(len(calls), 2 if expected_exit == 0 else 1)
                self.assertEqual(calls[0][:4], ["/usr/bin/codesign", "--verify", "--deep", "--strict"])
                self.assertTrue(app.exists())
                self.assertTrue((root / "evidence/teardown.json").exists())
                self.assertEqual((root / "evidence/desktop-subject.json").exists(), expected_exit == 0)

    def test_ac3_preflight_records_version_operands_without_relaxing_guard(self):
        import os
        import plistlib
        import tempfile
        from pathlib import Path
        from unittest.mock import patch

        for actual in ("14.11.2", "14.11.3", 14, ["14.11.2"]):
            with self.subTest(actual=actual), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                contents = root / "SubKit.app" / "Contents"
                contents.mkdir(parents=True)
                (contents / "Info.plist").write_bytes(plistlib.dumps({
                    "CFBundleShortVersionString": actual, "CFBundleExecutable": "SubKit"}))
                with patch.dict(os.environ, {"QA_RUNTIME": tmp, "QA_VERSION": "14.11.2"}), \
                     patch("sys.argv", ["run.py", "--only", "desktop-language-persists"]), \
                     patch.object(run.subprocess, "run", side_effect=RuntimeError("compiler boundary")) as child:
                    if actual == "14.11.2":
                        with self.assertRaisesRegex(RuntimeError, "compiler boundary"):
                            run.main()
                        self.assertEqual(child.call_count, 1)
                    else:
                        with self.assertRaisesRegex(SystemExit, "installed bundle version differs"):
                            run.main()
                        child.assert_not_called()
                path = root / "evidence" / "desktop-preflight.json"
                self.assertTrue(path.exists(), "preflight operands must survive early exit")
                evidence = json.loads(path.read_text())
                self.assertEqual(evidence, {
                    "source": "native-suite-preflight", "bundle_basename": "SubKit.app",
                    "expected_version": "14.11.2", "plist_version_repr": repr(actual),
                    "plist_version_type": type(actual).__name__, "matches": actual == "14.11.2"})
                self.assertNotIn(tmp, path.read_text())

    def context(self, **captures):
        return SimpleNamespace(captures=captures, transcripts=[{"pid": 101}, {"pid": 202}],
            read_json=lambda _: {"settings": {"locale": "system"}},
            store_after_phase=lambda i: {"settings": {"locale": "de" if i == 0 else "system"}})

    def test_ac1_registered_phase_accepts_both_release_locales(self):
        # Literal labels from v14.11.2 i18n.ts: removing any locale selector
        # must stop this phase before the independent replacement readback.
        locales = [
            ("Welcome to SubKit Desktop", "Use an invitation link", "Invitation link",
             "Open invitation",
             "This isn’t a complete invitation link. Copy the whole link from the invitation email."),
            ("Willkommen bei SubKit Desktop", "Einladungslink verwenden", "Einladungslink",
             "Einladung öffnen",
             "Das ist kein vollständiger Einladungslink. Kopiere den ganzen Link aus der Einladungs-Mail."),
        ]
        journey = journeys.by_id()["desktop-correct-malformed-invitation-input"]
        for welcome, entry, field, submit, error in locales:
            with self.subTest(welcome=welcome):
                phase = journey.phases[0]
                self.assertEqual([s["op"] for s in phase],
                    ["attach", "wait_text", "press", "wait_text", "set_field",
                     "press", "wait_text", "screenshot", "set_field", "read_field", "screenshot"])
                # Check the emitted driver contract at every localized boundary.
                for index, label in ((1, welcome), (2, entry), (3, field),
                                     (4, field), (5, submit), (6, error),
                                     (8, field), (9, field)):
                    self.assertIn(label, phase[index]["any"], f"step {index}")
                self.assertTrue(phase[6]["assert"])
                self.assertEqual(phase[4]["text"], "incomplete")
                self.assertEqual(phase[8]["text"], "replacement text")
                self.assertEqual(phase[9]["as"], "invitation_replacement")
                ctx = self.context(**{phase[9]["as"]: phase[8]["text"]})
                self.assertTrue(all(a["passed"] for a in journey.check(ctx)))
                ctx.captures[phase[9]["as"]] = phase[4]["text"]
                self.assertFalse(all(a["passed"] for a in journey.check(ctx)))

    def test_ac1_replacement_is_independently_read_back(self):
        self.assertIn("desktop-correct-malformed-invitation-input", journeys.by_id())
        ctx = self.context(invitation_replacement="replacement text")
        self.assertTrue(all(a["passed"] for a in journeys.check_malformed_invitation(ctx)))
        ctx.captures["invitation_replacement"] = "incomplete"
        self.assertFalse(all(a["passed"] for a in journeys.check_malformed_invitation(ctx)))

    def test_ac2_language_requires_restart_and_restore(self):
        self.assertIn("desktop-language-persists", journeys.by_id())
        good = dict(original_language="system", target_language="de", reopened_language="de", restored_language="system")
        ctx = self.context(**good)
        self.assertTrue(all(a["passed"] for a in journeys.check_language_persistence(ctx)))
        for field, value in [("reopened_language", "system"), ("restored_language", "de"),
                             ("target_language", "system"), ("original_language", None)]:
            with self.subTest(field=field):
                ctx = self.context(**{**good, field: value})
                self.assertFalse(all(a["passed"] for a in journeys.check_language_persistence(ctx)))
        ctx = self.context(**good)
        ctx.transcripts[1]["pid"] = 101
        self.assertFalse(all(a["passed"] for a in journeys.check_language_persistence(ctx)))

    def test_ac2_diagnostics_bound_and_redact_unrelated_ax_values(self):
        row = {"index": 2, "op": "read_language", "detail": {"language_diagnostics": {
            "first_missing": "de-toggle", "controls": [{"role": "AXStaticText",
                "labels": ["EN", "synthetic private note"], "relation": "child",
                "attributes": {"AXValue": "synthetic secret", "AXSelected": None}}
                for _ in range(100)]}}}
        result = run.language_diagnostics([{"steps": [row], "failed_step": row}])
        controls = result["observations"][0]["controls"]
        self.assertEqual(len(controls), 60)
        self.assertEqual(controls[0]["attributes"], {"AXValue": "[redacted]", "AXSelected": None})
        self.assertEqual(controls[0]["labels"], ["EN", "[redacted]"])
        earlier = {"index": 1, "op": "click", "detail": {"visible": "private window"}}
        result = run.language_diagnostics([{"steps": [], "failed_step": earlier}, {"steps": [row]}])
        self.assertEqual(result["first_failed_step"], {"phase": 0, "index": 1, "op": "click"})
        self.assertEqual(result["observations"][0]["phase"], 1)

    def test_ac2_settings_checkpoint_precedes_each_language_read(self):
        for phase in journeys.by_id()["desktop-language-persists"].phases:
            read_index = next(i for i, step in enumerate(phase) if step["op"] == "read_language")
            self.assertEqual(phase[read_index - 1]["op"], "verify_settings")
            self.assertFalse(phase[read_index - 1].get("assert", False))

    def test_ac2_navigation_failure_retains_safe_boundary_evidence(self):
        for missing in ("entry-surface", "frontmost", "event-access", "shortcut-post", "settings-surface"):
            row = {"index": 1, "op": "navigate_settings", "ok": False,
                "detail": {"language_diagnostics": {"first_missing": missing, "controls": [],
                    "visual_markers": ["welcome", "private note"],
                    "navigation": {"entry_ready": False, "frontmost": None, "event_access": True,
                        "shortcut_posted": False, "private": "private note"},
                    "entry_surface": {"observed": False, "windows": [{"markers": ["welcome", "private"],
                        "roles": {"AXGroup": 9}, "title": "private note"}]}}}}
            diagnostic = run.language_diagnostics([{"steps": [row], "failed_step": row}])
            self.assertEqual(diagnostic["first_failed_step"]["op"], "navigate_settings")
            observation = diagnostic["observations"][0]
            self.assertEqual(observation["first_missing"], missing)
            self.assertEqual(observation["visual_markers"], ["welcome"])
            self.assertEqual(observation["navigation"], {"entry_ready": False, "frontmost": None,
                "event_access": True, "shortcut_posted": False})
            self.assertEqual(observation["entry_surface"]["windows"],
                [{"markers": ["welcome"], "roles": {"AXGroup": 9}}])
            self.assertNotIn("private", json.dumps(diagnostic))
            self.assertEqual(run.classify([{"status": "step_failed", "failed_step": row}], [], None, None)[0],
                "inconclusive")

    def test_ac2_native_menu_outcomes_are_retained_without_private_labels(self):
        for status in ("missing", "ambiguous", "disabled", "press-failed", "pressed"):
            missing = "none" if status == "pressed" else "settings-menu-" + status
            row = {"index": 1, "op": "navigate_settings", "detail": {"language_diagnostics": {
                "first_missing": missing, "settings_menu": {"status": status, "matches": 2,
                "enabled": False, "title": "private"}}}}
            observation = run.language_diagnostics([{"steps": [row]}])["observations"][0]
            self.assertEqual(observation["first_missing"], missing)
            self.assertEqual(observation["settings_menu"], {"status": status, "matches": 2, "enabled": False})

    def test_ac2_profile_snapshots_are_diagnostics_only(self):
        for snapshot in (None, {}, [], "unexpected", {"settings": None},
                         {"settings": []}, {"settings": {"locale": "en"}}):
            with self.subTest(snapshot=snapshot):
                ctx = self.context(original_language="system", target_language="de",
                                   reopened_language="de", restored_language="system")
                ctx.transcripts = [{"pid": 101, "status": "completed"},
                                   {"pid": 202, "status": "completed"}]
                ctx.store_after_phase = lambda _: snapshot
                assertions = journeys.check_language_persistence(ctx)
                self.assertEqual(run.classify(ctx.transcripts, assertions, None, None)[0], "passed")
                expected_locale = "en" if snapshot == {"settings": {"locale": "en"}} else None
                self.assertEqual(assertions[2]["diagnostics"], {"profile_locale": expected_locale})
                self.assertEqual(assertions[3]["diagnostics"], {"profile_locale": expected_locale})
                ctx.captures["reopened_language"] = "system"
                assertions = journeys.check_language_persistence(ctx)
                self.assertEqual(run.classify(ctx.transcripts, assertions, None, None)[0], "failed")

    def test_ac2_restores_nondefault_original_languages(self):
        for original, target in [("de", "en"), ("en", "de")]:
            ctx = self.context(original_language=original, target_language=target,
                               reopened_language=target, restored_language=original)
            ctx.store_after_phase = lambda i: {"settings": {"locale": target if i == 0 else original}}
            self.assertTrue(all(a["passed"] for a in journeys.check_language_persistence(ctx)))

    def test_ac2_original_language_reaches_restore_phase(self):
        ctx = self.context(original_language="en")
        ctx.journey = SimpleNamespace(folder=False)
        self.assertEqual(run.phase_mapping(ctx, {})["original_language"], "en")

class LocalReleaseTest(unittest.TestCase):
    def test_invitation_uses_fresh_readonly_release_instead_of_smoke_bundle(self):
        self.check_fresh_release("desktop-correct-malformed-invitation-input")

    def test_language_uses_fresh_readonly_release_instead_of_smoke_bundle(self):
        self.check_fresh_release("desktop-language-persists")

    def check_fresh_release(self, case, failure=None, verdict="passed", output=None):
        import hashlib
        import os
        import plistlib
        import tempfile
        from pathlib import Path
        from unittest.mock import patch
        import local
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            smoke = root / "SubKit.app"
            (smoke / "Contents").mkdir(parents=True)
            (smoke / "Contents/Info.plist").write_bytes(plistlib.dumps({"CFBundleShortVersionString": "14.11.9"}))
            (smoke / "changed").write_text("14.11.9")
            dmg = b"pinned dmg"
            release = {"version": "14.11.2", "tag": "v14.11.2", "product_commit": "a" * 40,
                       "asset_digests": {"subkit-desktop-mac-arm64.dmg": hashlib.sha256(dmg).hexdigest()}}
            launches = []
            locked = []
            def command(args, **kwargs):
                if args[0] == "bash":
                    prepared = Path(kwargs["env"]["QA_RUNTIME"])
                    self.assertNotEqual(prepared, root)
                    (prepared / "SubKit.app").mkdir()
                    (prepared / "subkit-desktop-mac-arm64.dmg").write_bytes(dmg)
                elif args[0] == "hdiutil" and args[1] == "attach":
                    self.assertIn("-readonly", args)
                    mount = Path(args[args.index("-mountpoint") + 1])
                    contents = mount / "SubKit.app/Contents"
                    contents.mkdir(parents=True)
                    (contents / "Info.plist").write_bytes(plistlib.dumps({"CFBundleShortVersionString": "14.11.2"}))
                elif args[0] == local.sys.executable:
                    runtime = Path(kwargs["env"]["QA_RUNTIME"])
                    app = runtime / "SubKit.app"
                    self.assertTrue(app.is_symlink())
                    self.assertNotEqual(app.resolve(), smoke)
                    launches.append(app.resolve())
                    work = runtime / "evidence/nightly" / case
                    work.mkdir(parents=True)
                    (work / "result.json").write_text(json.dumps({"id": case, "status": verdict,
                        "reason": "original observation", "teardown": {"profile_removed": failure != "profile",
                        "remaining_pids": [], "folder_removed": True}}))
                    if failure == "profile":
                        (work / "profile").mkdir()
                        (work / "profile/private").write_text("synthetic secret")
                    if failure == "removal":
                        directory = runtime / "locked"
                        directory.mkdir()
                        (directory / "file").write_text("synthetic")
                        directory.chmod(0o500)
                        locked.append(directory)
                elif args[:2] == ["hdiutil", "detach"] and failure == "detach":
                    return SimpleNamespace(returncode=1)
                return SimpleNamespace(returncode=0)
            with patch.dict(os.environ, QA_RUNTIME=folder, QA_RELEASE=json.dumps(release)), \
                 patch.object(local.platform, "system", return_value="Darwin"), \
                 patch.object(local.platform, "machine", return_value="arm64"), \
                 patch.object(local.subprocess, "run", side_effect=command), \
                 patch.object(local.sys, "argv", ["local.py", "--only", case]):
                try:
                    code = local.main()
                finally:
                    for directory in locked:
                        if directory.exists():
                            directory.chmod(0o700)
                self.assertEqual(code == 0, failure is None)
            self.assertEqual(bool(list(root.glob("desktop-release-*"))), failure in ("removal", "detach"))
            if failure == "removal":
                self.assertEqual(len(list(root.glob("desktop-release-*/locked/file"))), 1)
            isolation = json.loads((root / "evidence/release-isolation.json").read_text())
            teardown = json.loads((root / "evidence/teardown.json").read_text())
            self.assertEqual(isolation["owned_runtime_removed"], failure not in ("removal", "detach"))
            self.assertEqual(teardown["remaining_project_resources"], 1 if failure in ("removal", "detach") else 0)
            self.assertEqual(teardown["compose_down_exit"] == 0, failure is None)
            exported = root / "evidence/nightly" / case
            self.assertFalse((exported / "profile").exists())
            self.assertEqual(json.loads((exported / "result.json").read_text())["status"], verdict)
            self.assertEqual(len(launches), 1)
            if failure != "removal":
                self.assertEqual(launches[0].exists(), failure == "detach")
            self.assertEqual((smoke / "changed").read_text(), "14.11.9")
            receipt = json.loads((root / "evidence/desktop-outer-preflight.json").read_text())
            self.assertTrue(receipt["version_matches"])
            self.assertTrue((root / "evidence/desktop-subject.json").exists())
            if output:
                import shutil
                shutil.copytree(root / "evidence", Path(output) / "evidence", dirs_exist_ok=True)
            return code

    def test_both_commands_verify_cleanup_after_real_removal(self):
        import os
        self.assertNotEqual(os.geteuid(), 0, "permission regression requires non-root execution")
        for case in ("desktop-language-persists", "desktop-correct-malformed-invitation-input"):
            for failure in (None, "profile", "removal", "detach"):
                for verdict in ("passed", "failed"):
                    with self.subTest(case=case, failure=failure, verdict=verdict):
                        self.check_fresh_release(case, failure, verdict)

    def test_ac3_prepares_pinned_bundle_records_identity_and_cleans_up(self):
        import hashlib
        import json
        import os
        import tempfile
        from pathlib import Path
        from unittest.mock import patch
        import local
        with tempfile.TemporaryDirectory() as folder:
            runtime = Path(folder)
            digest = hashlib.sha256(b"signed fixture").hexdigest()
            release = {"tag": "v14.8.0", "product_commit": "a" * 40,
                       "asset_digests": {"subkit-desktop-mac-arm64.dmg": digest}}
            calls = []
            def process(command, **kwargs):
                calls.append(command)
                if command[0] == "bash":
                    (runtime / "SubKit.app").mkdir()
                    (runtime / "subkit-desktop-mac-arm64.dmg").write_bytes(b"signed fixture")
                return SimpleNamespace(returncode=0)
            with patch.dict(os.environ, QA_RUNTIME=folder, QA_RELEASE=json.dumps(release)), \
                 patch.object(local.platform, "system", return_value="Darwin"), \
                 patch.object(local.platform, "machine", return_value="arm64"), \
                 patch.object(local.subprocess, "run", side_effect=process), \
                 patch.object(local.sys, "argv", ["local.py", "--only", "desktop-language-persists"]):
                self.assertEqual(local.main(runtime_override=runtime), 0)
            identity = json.loads((runtime / "evidence/desktop-subject.json").read_text())
            self.assertEqual(identity["dmg_sha256"], digest)
            self.assertEqual(identity["tag"], "v14.8.0")
            self.assertEqual(calls[-1][-2:], ["--only", "desktop-language-persists"])
            self.assertFalse((runtime / "SubKit.app").exists())
            self.assertTrue(json.loads((runtime / "evidence/teardown.json").read_text())["owned_bundle_removed"])

    def test_ac3_hosted_preinstalled_bundle_is_verified_and_retained(self):
        import hashlib
        import json
        import os
        import plistlib
        import tempfile
        from pathlib import Path
        from unittest.mock import patch
        import local
        with tempfile.TemporaryDirectory() as folder:
            runtime = Path(folder)
            app = runtime / "SubKit.app"
            (app / "Contents").mkdir(parents=True)
            (app / "Contents/Info.plist").write_bytes(plistlib.dumps({"CFBundleShortVersionString": "14.8.0"}))
            (runtime / "subkit-desktop-mac-arm64.dmg").write_bytes(b"signed fixture")
            release = {"tag": "v14.8.0", "version": "14.8.0", "product_commit": "a" * 40,
                       "asset_digests": {"subkit-desktop-mac-arm64.dmg": hashlib.sha256(b"signed fixture").hexdigest()}}
            calls = []
            def process(command, **kwargs):
                calls.append(command)
                self.assertNotEqual(command[0], "bash", "must not overwrite the hosted bundle")
                return SimpleNamespace(returncode=0)
            with patch.dict(os.environ, QA_RUNTIME=folder, QA_RELEASE=json.dumps(release)), \
                 patch.object(local.platform, "system", return_value="Darwin"), \
                 patch.object(local.platform, "machine", return_value="arm64"), \
                 patch.object(local.subprocess, "run", side_effect=process):
                self.assertEqual(local.main(runtime_override=runtime), 0)
            self.assertEqual(calls[0][:4], ["/usr/bin/codesign", "--verify", "--deep", "--strict"])
            self.assertTrue(app.exists())

    def test_ac3_digest_mismatch_never_launches_journeys(self):
        import json
        import os
        import tempfile
        from pathlib import Path
        from unittest.mock import patch
        import local
        with tempfile.TemporaryDirectory() as folder:
            runtime = Path(folder)
            release = {"tag": "v14.8.0", "asset_digests": {"subkit-desktop-mac-arm64.dmg": "0" * 64}}
            calls = []
            def process(command, **kwargs):
                calls.append(command)
                (runtime / "SubKit.app").mkdir()
                (runtime / "subkit-desktop-mac-arm64.dmg").write_bytes(b"wrong artifact")
                return SimpleNamespace(returncode=0)
            with patch.dict(os.environ, QA_RUNTIME=folder, QA_RELEASE=json.dumps(release)), \
                 patch.object(local.platform, "system", return_value="Darwin"), \
                 patch.object(local.platform, "machine", return_value="arm64"), \
                 patch.object(local.subprocess, "run", side_effect=process):
                self.assertEqual(local.main(runtime_override=runtime), 77)
            self.assertEqual(len(calls), 1)
            self.assertFalse((runtime / "SubKit.app").exists())
            self.assertFalse((runtime / "evidence/desktop-subject.json").exists())



class AcceptanceRegressionTest(unittest.TestCase):
    def execute(self, transcript, existing=(), crash=False, late_process=False,
                journey_id='desktop-correct-malformed-invitation-input', mutation=None, profile_failure=False):
        import json
        import tempfile
        from pathlib import Path
        from unittest.mock import patch, Mock
        from contextlib import ExitStack
        journey = journeys.by_id()[journey_id]
        process = Mock(pid=202)
        process.poll.return_value = None
        processes = [Mock(pid=101), process] if isinstance(transcript, list) else [process]
        for owned in processes:
            owned.poll.return_value = None
        real_command = run.subprocess.run
        real_popen = run.subprocess.Popen
        def command(args, **kwargs):
            if args[0] == 'driver':
                self.assertEqual(kwargs['env']['QA_TESTED_APP_BUNDLE'], str(app.resolve()))
                if crash:
                    (Path(folder) / journey.id / 'console.raw').write_text('private runtime token\n')
                    raise crash
                payload = transcript[len(launch.call_args_list) - 1] if isinstance(transcript, list) else transcript
                Path(args[3]).write_text(json.dumps({**payload, 'pid': int(args[1])}))
            if len(args) > 1 and args[1].endswith('/qa/evidence.py'):
                with patch.object(run.subprocess, 'Popen', real_popen):
                    return real_command(args, **kwargs)
            return SimpleNamespace(returncode=1 if mutation == 'signature' and stop.called else 0, stdout=b'', stderr=b'')
        with tempfile.TemporaryDirectory() as folder, ExitStack() as stack:
            import plistlib
            app = Path(folder) / 'SubKit.app'
            (app / 'Contents/MacOS').mkdir(parents=True)
            info = {'CFBundleShortVersionString': '14.11.2', 'CFBundleIdentifier': 'test.subkit',
                    'CFBundleExecutable': 'SubKit'}
            (app / 'Contents/Info.plist').write_bytes(plistlib.dumps(info))
            (app / 'Contents/MacOS/SubKit').write_bytes(b'executable')
            def stopped(proc):
                if mutation == 'version':
                    info['CFBundleShortVersionString'] = '14.11.9'
                    (app / 'Contents/Info.plist').write_bytes(plistlib.dumps(info))
                if mutation == 'executable':
                    (app / 'Contents/MacOS/SubKit').write_bytes(b'changed executable')
                return False
            process_checks = 0
            def running_pids(_):
                nonlocal process_checks
                process_checks += 1
                if mutation == 'between-launches' and process_checks == 3:
                    info['CFBundleShortVersionString'] = '14.11.9'
                    (app / 'Contents/Info.plist').write_bytes(plistlib.dumps(info))
                return list(existing)
            def late_pids(_):
                nonlocal process_checks
                process_checks += 1
                return [] if process_checks <= 2 else [101]
            stack.enter_context(patch.object(run, 'running',
                side_effect=late_pids if late_process else running_pids))
            # bug #1589: leftover Desktop processes are awaited (bounded); keep the bound short here.
            stack.enter_context(patch.object(run, 'EXIT_WAIT_SECONDS', 0.05))
            stack.enter_context(patch.object(run, 'EXIT_POLL_SECONDS', 0.01))
            stack.enter_context(patch.object(run, 'downscale'))
            stack.enter_context(patch.object(run, 'LogWindow'))
            stack.enter_context(patch.object(run.LogWindow.return_value, 'collect', return_value=[]))
            stack.enter_context(patch.object(run.subprocess, 'run', side_effect=command))
            launch = stack.enter_context(patch.object(run.subprocess, 'Popen', side_effect=processes))
            stop = stack.enter_context(patch.object(run, 'stop', side_effect=stopped))
            kill = stack.enter_context(patch.object(run.os, 'kill'))
            if profile_failure:
                remove = run.shutil.rmtree
                def remove_except_profile(path, *args, **kwargs):
                    if Path(path).name == 'profile':
                        return None
                    return remove(path, *args, **kwargs)
                stack.enter_context(patch.object(run.shutil, 'rmtree', side_effect=remove_except_profile))
            args = (journey, app, 'SubKit', Path('driver'), Path(folder), '14.11.2', 'localhost')
            result = run.run_journey(*args)
            work = Path(folder) / journey.id
            self.assertEqual(json.loads((work / 'result.json').read_text()), result)
            if crash:
                self.assertEqual(result['status'], 'inconclusive')
                self.assertIn(type(crash).__name__, result['reason'])
                self.assertIn(str(crash), result['reason'])
                self.assertFalse((work / 'profile').exists())
                self.assertFalse((work / 'console.raw').exists())
                self.assertEqual((work / 'console.log').read_text(), '[runtime line omitted]\n')
                self.assertTrue(result['teardown']['profile_removed'])
                self.assertEqual(result['teardown']['remaining_pids'], [])
            kill.assert_not_called()
            if existing:
                launch.assert_not_called()
                stop.assert_not_called()
            else:
                self.assertIn(unittest.mock.call(processes[0]), stop.call_args_list)
            return result

    def test_invitation_rejects_bundle_change_during_execution(self):
        for mutation in (None, 'version', 'executable', 'signature'):
            with self.subTest(mutation=mutation):
                result = self.execute(self.transcript(True), mutation=mutation)
                self.assertEqual(result['status'], 'passed' if mutation is None else 'inconclusive')
                self.assertEqual(len(result['bundle_checks']), 2)
                if mutation:
                    self.assertFalse(result['bundle_checks'][-1]['matches'])

    def test_profile_removal_failure_never_passes_and_preserves_product_failure(self):
        language = [
            {'status': 'completed', 'steps': [], 'captures': {'original_language': 'system', 'target_language': 'de'}},
            {'status': 'completed', 'steps': [], 'captures': {'reopened_language': 'de', 'restored_language': 'system'}}]
        for case, transcript in [('desktop-language-persists', language),
                                 ('desktop-correct-malformed-invitation-input', self.transcript(True))]:
            result = self.execute(transcript, journey_id=case, profile_failure=True)
            self.assertFalse(result['teardown']['profile_removed'])
            self.assertEqual(result['status'], 'inconclusive')
        result = self.execute(self.transcript(False), profile_failure=True)
        self.assertEqual(result['status'], 'failed')
        self.assertFalse(result['teardown']['profile_removed'])

    def test_ac2_binds_release_across_restart(self):
        transcripts = [
            {'pid': 101, 'status': 'completed', 'steps': [], 'captures': {
                'original_language': 'system', 'target_language': 'de'}},
            {'pid': 202, 'status': 'completed', 'steps': [], 'captures': {
                'reopened_language': 'de', 'restored_language': 'system'}}]
        for mutation in (None, 'version', 'executable', 'signature', 'between-launches'):
            with self.subTest(mutation=mutation):
                result = self.execute(transcripts, journey_id='desktop-language-persists', mutation=mutation)
                self.assertEqual(result['status'], 'passed' if mutation is None else 'inconclusive')
                self.assertTrue(result['bundle_checks'])
                if mutation is None:
                    self.assertEqual(len(result['bundle_checks']), 4)
                    self.assertTrue(all(row['matches'] for row in result['bundle_checks']))
                if mutation:
                    self.assertIn('bundle', result['reason'])
                    self.assertEqual(len(result['phases']), 1)
                    if mutation == 'between-launches':
                        self.assertEqual(result['bundle_checks'][-1]['boundary'], 'before-launch')
                        self.assertFalse(result['bundle_checks'][-1]['matches'])

    def transcript(self, success):
        phase = journeys.by_id()['desktop-correct-malformed-invitation-input'].phases[0]
        index = next(i for i, step in enumerate(phase) if step.get('assert') and step.get('op') == 'wait_text')
        rows = [{'index': i, 'op': step['op'], 'ok': True, 'detail': {}, 'assert': step.get('assert', False)}
                for i, step in enumerate(phase[:index + 1] if not success else phase)]
        rows[index].update(ok=success, detail={'source': 'ax', 'found': ['observed incomplete invitation'] if success else [],
                                              'visible': [] if success else ['Unexpected validation message']})
        return {'pid': 202, 'status': 'completed' if success else 'assertion_failed', 'steps': rows,
                'failed_step': None if success else rows[index],
                'captures': {'invitation_replacement': 'replacement text'} if success else {}}

    def test_ac1_observed_explanation_is_retained_in_verdict(self):
        result = self.execute(self.transcript(True))
        self.assertEqual(result['status'], 'passed')
        observation = next(a for a in result['assertions'] if a.get('channel') == 'ax')
        self.assertEqual(observation['observed']['found'], ['observed incomplete invitation'])
        self.assertNotEqual(observation['expected'], observation['observed'])

    def test_ac1_failed_explanation_retains_actual_text_and_unexecuted_steps(self):
        result = self.execute(self.transcript(False))
        self.assertEqual(result['status'], 'failed')
        observation = next(a for a in result['assertions'] if a.get('channel') == 'ax')
        self.assertEqual(observation['observed']['visible'], ['Unexpected validation message'])
        replacement = next(a for a in result['assertions'] if a['name'] == 'Accessibility reads the replacement invitation text')
        self.assertEqual(replacement['status'], 'not_run')
        self.assertIsNone(replacement['passed'])
        import json
        from unittest.mock import patch
        with patch.object(run.subprocess, 'run') as command:
            run.spec_result(result)
        args = command.call_args.args[0]
        actual = json.loads(args[args.index('--actual') + 1])
        self.assertIn(observation, actual['assertions'])
        self.assertIn(replacement, actual['assertions'])

    def test_ac2_language_diagnostics_survive_case_receipt_without_changing_verdict(self):
        detail = {"reason": "language-selection-unavailable", "language_diagnostics": {
            "first_missing": "unique-selection", "controls": [
                {"role": "AXRadioButton", "labels": ["DE", "private@example.test"],
                 "attributes": {"AXSelected": False, "AXValue": 0, "AXTitle": "secret"},
                 "relation": "language-label", "private": "token"}],
            "raw_window": "private window"}}
        row = {"index": 2, "op": "read_language", "ok": False, "assert": False, "detail": detail}
        transcript = {"pid": 202, "status": "step_failed", "steps": [row],
                      "failed_step": {**row, "ax_texts": ["private window"]}, "captures": {}}
        result = self.execute(transcript, journey_id="desktop-language-persists")
        self.assertEqual(result["status"], "inconclusive")
        diagnostic = result.get("language_diagnostics")
        self.assertIsNotNone(diagnostic)
        self.assertEqual(diagnostic["first_failed_step"], {"phase": 0, "index": 2, "op": "read_language"})
        observation = diagnostic["observations"][0]
        self.assertEqual(observation["first_missing"], "unique-selection")
        self.assertEqual(observation["controls"], [{"role": "AXRadioButton", "labels": ["DE", "[redacted]"],
            "attributes": {"AXSelected": False, "AXValue": 0}, "relation": "language-label"}])
        import json
        self.assertNotIn("private", json.dumps(diagnostic))
        self.assertNotIn("secret", json.dumps(diagnostic))
        self.assertNotIn("language_diagnostics", self.execute(self.transcript(True)))

    def test_ac2_settings_failure_retains_safe_surface_evidence(self):
        for observed in (False, True):
            with self.subTest(observed=observed):
                row = {"index": 2, "op": "verify_settings", "ok": observed,
                    "detail": {"language_diagnostics": {"first_missing": "none" if observed else "settings-surface",
                        "controls": [], "settings_surface": {"observed": observed,
                            "windows": [{"markers": ["launch-at-login", "notifications", "connect-form", "private"],
                                "roles": {"AXButton": 7, "secret": 99}, "title": "private"}]}}}}
                transcript = {"pid": 202, "status": "step_failed", "steps": [row],
                    "failed_step": row, "captures": {}}
                result = self.execute(transcript, journey_id="desktop-language-persists")
                self.assertEqual(result["status"], "inconclusive")
                diagnostic = result["language_diagnostics"]
                self.assertEqual(diagnostic["first_failed_step"]["op"], "verify_settings")
                observation = diagnostic["observations"][0]
                self.assertEqual(observation["first_missing"], "none" if observed else "settings-surface")
                self.assertEqual(observation["settings_surface"], {"observed": observed,
                    "windows": [{"markers": ["launch-at-login", "notifications", "connect-form"], "roles": {"AXButton": 7}}]})

    def test_recovery_status_is_bounded_and_retained_in_failed_case(self):
        sample = {"web_areas": 0, "markers": 0, "private": "private text"}
        row = {"index": 1, "op": "navigate_settings", "ok": False,
            "detail": {"language_diagnostics": {"first_missing": "recovery-write",
                "post_menu_surface": {"observed": False, "web_area": False,
                    "windows": [{"markers": [], "roles": {"AXWindow": 1, "AXGroup": 9, "AXButton": 3}}]},
                "ax_recovery": [{"before": sample, "after": sample,
                    "off_status": -25204, "on_status": 0, "private": "private"}] * 8}}}
        result = self.execute({"pid": 101, "status": "step_failed", "steps": [row],
            "failed_step": row}, journey_id="desktop-language-persists")
        observation = result["language_diagnostics"]["observations"][0]
        self.assertEqual(observation["first_missing"], "recovery-write")
        self.assertEqual(observation["post_menu_surface"], row["detail"]["language_diagnostics"]["post_menu_surface"])
        self.assertEqual(observation["ax_recovery"], [{"before": {"web_areas": 0, "markers": 0},
            "after": {"web_areas": 0, "markers": 0}, "off_status": -25204, "on_status": 0}] * 3)
        self.assertNotIn("private", json.dumps(observation))
        self.assertEqual(result["status"], "inconclusive")

    def test_post_menu_capture_outcomes_are_bounded_and_do_not_pass_settings(self):
        for status in ("capture-failed", "recognition-failed", "recognized"):
            row = {"index": 1, "op": "navigate_settings", "ok": False,
                "detail": {"language_diagnostics": {"first_missing": "settings-surface",
                    "visual_capture": [{"status": status, "text_count": 9000,
                        "text": "private text", "path": "/private/profile"}] * 10}}}
            result = self.execute({"pid": 101, "status": "step_failed", "steps": [row],
                "failed_step": row}, journey_id="desktop-language-persists")
            observation = result["language_diagnostics"]["observations"][0]
            self.assertEqual(observation["visual_capture"],
                [{"status": status, "text_count": 1000}] * 8)
            self.assertNotIn("private", json.dumps(observation))
            self.assertEqual(result["status"], "inconclusive")

    def test_ac2_supported_entry_evidence_survives_failed_navigation(self):
        for missing in ("entry-open", "entry-process", "frontmost", "entry-surface"):
            row = {"index": 1, "op": "navigate_settings", "ok": False,
                "detail": {"language_diagnostics": {"first_missing": missing,
                    "activation": {"requested": True, "completed": True, "same_process": False,
                        "same_bundle": False, "error": True, "private": "private path"},
                    "before_activation": {"observed": False, "visible_windows": 1,
                        "web_area": False, "windows": []},
                    "entry_surface": {"observed": False, "visible_windows": 2,
                        "web_area": True, "windows": []}}}}
            result = self.execute({"pid": 101, "status": "step_failed", "steps": [row], "failed_step": row},
                journey_id="desktop-language-persists")
            observation = result["language_diagnostics"]["observations"][0]
            self.assertEqual(observation["first_missing"], missing)
            self.assertEqual(observation["activation"], {"requested": True, "completed": True,
                "same_process": False, "same_bundle": False, "error": True})
            self.assertEqual(observation["before_activation"]["visible_windows"], 1)
            self.assertFalse(observation["before_activation"]["web_area"])
            self.assertTrue(observation["entry_surface"]["web_area"])
            self.assertNotIn("private", json.dumps(observation))
            self.assertEqual(result["status"], "inconclusive")

    def test_ac2_unready_entry_is_archived_as_inconclusive(self):
        row = {"index": 1, "op": "navigate_settings", "ok": False,
            "detail": {"language_diagnostics": {"first_missing": "entry-surface", "controls": [],
                "navigation": {"entry_ready": False, "frontmost": None, "event_access": None,
                    "shortcut_posted": False},
                "entry_surface": {"observed": False, "windows": [{"markers": [],
                    "roles": {"AXWindow": 1, "AXGroup": 9, "AXButton": 3}}]}}}}
        result = self.execute({"pid": 202, "status": "step_failed", "steps": [row],
            "failed_step": row, "captures": {}}, journey_id="desktop-language-persists")
        self.assertEqual(result["status"], "inconclusive")
        observation = result["language_diagnostics"]["observations"][0]
        self.assertEqual(observation["first_missing"], "entry-surface")
        self.assertFalse(observation["navigation"]["shortcut_posted"])
        self.assertEqual(result["language_diagnostics"]["first_failed_step"]["op"], "navigate_settings")

    def test_ac3_existing_process_is_never_terminated(self):
        for journey_id in ('desktop-correct-malformed-invitation-input', 'desktop-language-persists'):
            for success in (True, False):
                result = self.execute(self.transcript(success), existing=[101], journey_id=journey_id)
                self.assertEqual(result['status'], 'blocked')

    def test_ac3_owned_process_is_cleaned_up_after_driver_crash(self):
        for journey_id in ('desktop-correct-malformed-invitation-input', 'desktop-language-persists'):
            for error in (FileNotFoundError('native driver missing'), PermissionError('native driver not executable'),
                          RuntimeError('driver unavailable')):
                with self.subTest(journey=journey_id, error=type(error).__name__):
                    self.execute({}, crash=error, journey_id=journey_id)

class BrowserOwnershipTest(unittest.TestCase):
    def test_prelaunched_browser_is_tracked_even_when_probe_fails(self):
        import os
        import tempfile
        from pathlib import Path
        from unittest.mock import patch, Mock
        owned = []
        process = Mock(pid=303)
        with tempfile.TemporaryDirectory() as folder, \
             patch.dict(os.environ, RUNNER_TEMP=folder), \
             patch.object(Path, 'is_file', return_value=True), \
             patch.object(run.subprocess, 'Popen', return_value=process), \
             patch.object(run.subprocess, 'run', side_effect=OSError('probe failed')), \
             patch.object(run.time, 'sleep'):
            result = run.browser_readiness_probe(Path(folder), 'http://localhost:9000', 'com.google.Chrome', owned)
        self.assertEqual(owned, [process])
        self.assertEqual(result['status'], 'inconclusive')

class PartialLanguageTest(unittest.TestCase):
    def test_unreached_language_readbacks_are_not_product_failures(self):
        ctx = InputPreferencesTest().context(original_language="en")
        ctx.transcripts = [{"pid": 202, "status": "assertion_failed"}]
        assertions = journeys.check_language_persistence(ctx)
        self.assertTrue(all(a.get("status") == "not_run" and a["passed"] is None for a in assertions))

    def test_foreign_process_appearing_during_run_is_left_alone(self):
        harness = AcceptanceRegressionTest()
        result = harness.execute(harness.transcript(True), late_process=True)
        self.assertEqual(result["teardown"]["remaining_pids"], [101])

    def test_update_readback_does_not_signal_relaunched_or_foreign_process(self):
        from pathlib import Path
        from unittest.mock import patch
        with patch.object(run, "bundle_version", return_value="14.8.0"), \
             patch.object(run, "running", return_value=[101]), \
             patch.object(run.os, "kill") as kill, \
             patch.object(run.time, "sleep"), \
             patch.object(run.subprocess, "run", return_value=SimpleNamespace(returncode=0, stderr="")):
            self.assertTrue(run.wait_for_update(Path("app"), "14.8.0", "SubKit")["codesign_ok"])
            kill.assert_not_called()


if __name__ == "__main__":
    unittest.main()
