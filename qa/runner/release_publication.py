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
        for mock in (patch.dict(os.environ, GITHUB_OUTPUT=str(root / "output"), GITHUB_STEP_SUMMARY=""),
                     patch.object(release, "EVIDENCE", root), patch.object(release, "api", self.api),
                     patch.object(release, "download", lambda tag, name, digest, path: path.write_text(self.files.get(name, ""))),
                     patch.object(release.subprocess, "run"), patch("time.sleep")):
            mock.start()
            self.addCleanup(mock.stop)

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
        with self.assertRaisesRegex(ValueError, "app.zip"):
            self.resolve()
        self.assertEqual(self.reads, 5)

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
