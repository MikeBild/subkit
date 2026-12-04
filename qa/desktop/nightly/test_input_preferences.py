"""QA-1: reject lost edits, stale language selection and ineffective restoration."""
import unittest
from types import SimpleNamespace
import journeys
import run


class InputPreferencesTest(unittest.TestCase):
    def context(self, **captures):
        return SimpleNamespace(captures=captures, transcripts=[{"pid": 101}, {"pid": 202}],
            read_json=lambda _: {"settings": {"locale": "system"}},
            store_after_phase=lambda i: {"settings": {"locale": "de" if i == 0 else "system"}})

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
        ctx = self.context(**good)
        ctx.store_after_phase = lambda _: {"settings": {"locale": "en"}}
        self.assertFalse(all(a["passed"] for a in journeys.check_language_persistence(ctx)))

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
                self.assertEqual(local.main(), 0)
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
                self.assertEqual(local.main(), 0)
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
                self.assertEqual(local.main(), 77)
            self.assertEqual(len(calls), 1)
            self.assertFalse((runtime / "SubKit.app").exists())
            self.assertFalse((runtime / "evidence/desktop-subject.json").exists())


if __name__ == "__main__":
    unittest.main()
