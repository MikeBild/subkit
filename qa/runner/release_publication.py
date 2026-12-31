"""Offline publication snapshots at the normal release resolver boundary."""
import hashlib
import subprocess
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import release


class Publication(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.metadata = dict(tag="v1.2.3", release_id=42, product_commit="abc", published_at="now")
        self.files = {"docker-compose.yml": "image: mikebild/subkit:1.2.3", "latest-mac.yml": "version: 1.2.3"}
        self.assets = {}
        for manifest, names in zip(release.MANIFESTS, (release.CLI_AND_COMPOSE, (*release.DESKTOP, "app.zip"))):
            self.files[manifest] = "".join("a" * 64 + "  " + name + "\n" for name in names)
            for name in (*names, manifest, manifest + ".sig"):
                self.assets[name] = "sha256:" + "a" * 64
        self.snapshots = [self.assets]
        self.reads = 0
        self.downloads = []
        self.output = root / "output"
        sleep = patch("time.sleep")
        self.sleep = sleep.start()
        self.addCleanup(sleep.stop)
        for mock in (patch.dict(os.environ, GITHUB_OUTPUT=str(self.output), GITHUB_STEP_SUMMARY=""),
                     patch.object(release, "EVIDENCE", root), patch.object(release, "api", self.api),
                     patch.object(release, "download", self.download),
                     patch.object(release.subprocess, "run")):
            mock.start()
            self.addCleanup(mock.stop)

    def download(self, tag, name, digest, path):
        self.downloads.append(name)
        path.write_text(self.files.get(name, ""))

    def api(self, path):
        if path == "releases/42":
            return dict(tag_name="v1.2.4" if self.reads and getattr(self, "changed", False) else "v1.2.3", published_at="now", draft=False)
        if path == "git/ref/tags/v1.2.3":
            return {"object": dict(type="commit", sha="abc")}
        self.assertEqual(path, "releases/42/assets?per_page=100&page=1")
        snapshot = self.snapshots[min(self.reads, len(self.snapshots) - 1)]
        self.reads += 1
        return [dict(name=k, digest=v, size=self.reads) for k, v in snapshot.items()]

    def resolve(self):
        release.resolve(self.metadata, native_only=True)

    def resolve_linux(self):
        image = "mikebild/subkit:1.2.3@sha256:" + "b" * 64
        with patch.object(release, "engine_image", return_value=(image, "platform", "config", {})), \
                patch.object(release, "compose_pull_reference", return_value=image):
            release.resolve(self.metadata)

    def waited(self):
        return sum(call.args[0] for call in self.sleep.call_args_list)

    def assert_bounded_wait(self):
        # v14.20.0 needed 2 min 15 s from the Desktop manifest to the Mac archive.
        self.assertGreaterEqual(self.waited(), 180)
        self.assertLessEqual(self.waited(), 600)

    def without(self, *names):
        return {name: digest for name, digest in self.assets.items() if name not in names}

    def test_complete(self):
        self.resolve()
        self.assertEqual(self.reads, 1)

    def test_staged_upload(self):
        first = dict(self.assets)
        del first["app.zip"]
        self.snapshots = [first, dict(self.assets, **{"latest-mac.yml": None}), self.assets]
        self.resolve()
        self.assertEqual(self.metadata["asset_digests"], self.assets)
        self.assertEqual(set(self.metadata["asset_sizes"].values()), {3})

    def test_incomplete(self):
        del self.assets["app.zip"]
        with self.assertRaisesRegex(ValueError, "Desktop publication incomplete.*app.zip"):
            self.resolve()
        self.assert_bounded_wait()

    def test_mismatch_with_missing_file(self):
        self.assets["app.zip"] = None
        self.assets["latest-mac.yml"] = "sha256:" + "b" * 64
        with self.assertRaisesRegex(ValueError, "disagrees.*latest-mac"):
            self.resolve()
        self.assertEqual(self.reads, 1)

    def test_changed_release(self):
        self.changed = True
        self.assets["app.zip"] = None
        with self.assertRaisesRegex(ValueError, "Release metadata changed"):
            self.resolve()

    def test_changed_manifest(self):
        self.snapshots = [dict(self.assets, **{"app.zip": None}), dict(self.assets, SHA256SUMS="sha256:" + "b" * 64)]
        with self.assertRaisesRegex(ValueError, "disagrees.*SHA256SUMS"):
            self.resolve()
        self.assertEqual(self.reads, 2)

    def test_desktop_wrong_digest(self):
        self.assets["app.zip"] = "sha256:" + "b" * 64
        with self.assertRaisesRegex(ValueError, "disagrees.*app.zip"):
            self.resolve()
        self.sleep.assert_not_called()

    def test_desktop_upload_takes_as_long_as_v14_20_0(self):
        ready, self.assets["app.zip"] = dict(self.assets), None

        def publish(_delay):
            if self.waited() >= 135:
                self.snapshots = [ready]

        self.sleep.side_effect = publish
        self.resolve()
        self.assertEqual(self.metadata["asset_digests"], ready)

    def test_desktop_never_published(self):
        self.snapshots = [{name: "sha256:" + "a" * 64 for name in (*release.CLI_AND_COMPOSE, "SHA256SUMS", "SHA256SUMS.sig")}]
        with self.assertRaisesRegex(ValueError, "ships no signed Desktop build, missing SHA256SUMS-desktop$"):
            self.resolve()
        self.sleep.assert_not_called()

    def test_desktop_manifest_missing_during_upload(self):
        for name in ("SHA256SUMS-desktop", "SHA256SUMS-desktop.sig"):
            with self.subTest(name):
                self.sleep.reset_mock()
                self.snapshots = [self.without(name)]
                with self.assertRaisesRegex(ValueError, f"missing {name}$"):
                    self.resolve()
                self.assert_bounded_wait()

    def test_desktop_manifest_arrives_during_upload(self):
        self.snapshots = [self.without("SHA256SUMS-desktop", "SHA256SUMS-desktop.sig"),
                          dict(self.assets, **{"SHA256SUMS-desktop.sig": None}), self.assets]
        self.resolve()
        self.assertEqual(self.metadata["asset_digests"], self.assets)

    def test_linux_ignores_desktop_state(self):
        """Bug #1786: Linux suites were blocked while the Desktop files were still uploading."""
        linux = {*release.CLI_AND_COMPOSE, "SHA256SUMS", "SHA256SUMS.sig"}
        manifest = ("SHA256SUMS-desktop", "SHA256SUMS-desktop.sig")
        for state, assets, published in (
                ("complete", self.assets, "true"),
                ("manifest missing", self.without(*manifest), "false"),
                ("signature missing", self.without(manifest[1]), "false"),
                ("file missing", self.without("app.zip"), "true"),
                ("file without digest", dict(self.assets, **{"app.zip": None}), "true"),
                ("updater missing", self.without("latest-mac.yml"), "true"),
                ("wrong digest", dict(self.assets, **{"app.zip": "sha256:" + "b" * 64}), "true")):
            with self.subTest(state):
                self.snapshots, self.reads, self.downloads = [assets], 0, []
                self.output.unlink(missing_ok=True)
                self.resolve_linux()
                self.assertEqual(set(self.metadata["asset_digests"]), linux)
                self.assertEqual(set(self.metadata["asset_sizes"]), linux)
                self.assertEqual(self.downloads, ["SHA256SUMS", "SHA256SUMS.sig", "docker-compose.yml"])
                self.assertEqual(self.reads, 1)
                self.sleep.assert_not_called()
                self.assertIn(f"desktop={published}", self.output.read_text().splitlines())

    def test_linux_files_stay_strict(self):
        for state, digest in (("wrong", "sha256:" + "b" * 64), ("missing", None)):
            with self.subTest(state):
                self.snapshots = [dict(self.assets, **{"subkit-linux-x64": digest})]
                with self.assertRaisesRegex(ValueError, "disagrees.*subkit-linux-x64"):
                    self.resolve_linux()
                self.sleep.assert_not_called()

    def test_linux_signature_stays_strict(self):
        release.subprocess.run.side_effect = subprocess.CalledProcessError(1, "openssl")
        with self.assertRaises(subprocess.CalledProcessError):
            self.resolve_linux()

    def test_linux_records_digest_bound_source(self):
        image = "mikebild/subkit:1.2.3@sha256:" + "b" * 64
        with patch.object(release, "engine_image", return_value=(image, "platform", "config", {})), \
                patch.object(release, "compose_pull_reference", return_value="ghcr.io/" + image) as choose:
            release.resolve(self.metadata)
        choose.assert_called_once_with(self.files["docker-compose.yml"], "1.2.3", image)
        self.assertEqual(self.metadata["engine_image"], "ghcr.io/" + image)
        self.assertEqual(self.metadata["engine_linux_amd64_digest"], "platform")
        self.assertEqual(self.metadata["engine_config_digest"], "config")


class ComposeSource(unittest.TestCase):
    raw = b'{"schemaVersion":2}\n'
    image = "mikebild/subkit:1.2.3@sha256:" + hashlib.sha256(raw).hexdigest()
    published = "ghcr.io/mikebild/subkit:1.2.3"
    default = "${SUBKIT_IMAGE:-ghcr.io/mikebild/subkit:${SUBKIT_IMAGE_TAG:-1.2.3}}"

    def choose(self, document, failure=None):
        run = subprocess.run
        self.lookups = []

        def intercept(args, **kwargs):
            if args[0] == "bun":
                return run(args, **kwargs)
            self.lookups.append(args)
            self.assertEqual(args, ["docker", "buildx", "imagetools", "inspect", "--raw", "ghcr.io/" + self.image])
            if failure:
                raise failure
            return subprocess.CompletedProcess(args, 0, self.raw)

        with patch.object(subprocess, "run", side_effect=intercept):
            return release.compose_pull_reference(document, "1.2.3", self.image)

    def test_explicit_and_default(self):
        for ref in (self.published, self.default):
            self.assertEqual(self.choose("services:\n  engine:\n    image: " + ref), "ghcr.io/" + self.image)
            self.assertEqual(len(self.lookups), 1)

    def test_other_sources(self):
        for doc in ("# " + self.default, "services:\n  sidecar:\n    image: " + self.published,
                    "services:\n  engine:\n    image: " + self.published + "0",
                    "services:\n  engine:\n    image: mikebild/subkit:1.2.3"):
            self.assertEqual(self.choose(doc), self.image)
            self.assertEqual(self.lookups, [])

    def test_unavailable(self):
        for failure in (FileNotFoundError(), subprocess.TimeoutExpired("docker", 30), subprocess.CalledProcessError(1, "docker")):
            self.assertEqual(self.choose("services:\n  engine:\n    image: " + self.default, failure), self.image)

    def test_wrong_digest(self):
        self.raw = self.raw.rstrip()
        with self.assertRaisesRegex(ValueError, "manifest differs"):
            self.choose("services:\n  engine:\n    image: " + self.default)


if __name__ == "__main__":
    result = unittest.main(exit=False).result
    if not result.wasSuccessful():
        sys.exit(1)
    print("ok")
