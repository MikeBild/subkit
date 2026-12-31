import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installSubject, resolveReleaseSubject } from "./adapters/subject";
import { pinFile, type Subject, validateSubject } from "./core/subject";

const tag = "v1.2.3";
const common = {
  tag,
  version: "1.2.3",
  product_commit: "a".repeat(40),
  published_at: "2026-01-01T00:00:00Z",
  release_id: 7,
};
const linux = {
  ...common,
  engine_image: "example.test/engine@sha256:" + "b".repeat(64),
  engine_linux_amd64_digest: "sha256:" + "c".repeat(64),
  engine_config_digest: "sha256:" + "d".repeat(64),
  engine_revision_label: common.product_commit,
  asset_digests: { engine_linux_x64: "sha256:" + "e".repeat(64) },
  asset_sizes: { engine_linux_x64: 1024 },
};
const desktop = {
  ...common,
  artifact_scope: "native-macos",
  asset_digests: { "subkit-desktop-mac-arm64.dmg": "sha256:" + "f".repeat(64) },
  asset_sizes: { "subkit-desktop-mac-arm64.dmg": 2048 },
};

for (const release of [linux, { ...linux, engine_revision_label: null }, desktop]) {
  test(
    "carry verified metadata through the shard handoff: " +
      ("engine_image" in release
        ? release.engine_revision_label
          ? "Linux"
          : "no label"
        : "native"),
    async () => {
      const root = await mkdtemp(join(tmpdir(), "qa-release-"));
      try {
        await mkdir(join(root, "qa/coverage"), { recursive: true });
        const native = "artifact_scope" in release;
        await writeFile(
          join(root, "qa/release.py"),
          `import os,sys
from pathlib import Path
assert sys.argv[1:] == ["${native ? "resolve-native" : "resolve-tag"}", "${tag}"]
Path(os.environ["GITHUB_OUTPUT"]).write_text('release=${JSON.stringify(release)}')
`,
        );
        const prepared = await resolveReleaseSubject(root, tag, root, native);
        const subject = validateSubject(JSON.parse(JSON.stringify(prepared)));
        const file = join(root, "subject.json");
        const env = await installSubject(root, subject, file);
        const expected = { ...release, subject: "release" };
        expect(JSON.parse(env.QA_RELEASE ?? "")).toEqual(expected);
        expect(await Bun.file(file).json()).toEqual(expected);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );
}

// Bug #1786: Linux metadata names no Desktop files, the pin still says whether the release ships them.
test.each([true, false])("a Linux subject keeps the pin's Desktop flag: %p", async (published) => {
  const root = await mkdtemp(join(tmpdir(), "qa-release-"));
  try {
    await mkdir(join(root, "qa"), { recursive: true });
    await writeFile(
      join(root, "qa/release.py"),
      `import os
from pathlib import Path
Path(os.environ["GITHUB_OUTPUT"]).write_text('release=${JSON.stringify(linux)}\\ndesktop=${published}\\n')
`,
    );
    const prepared = await resolveReleaseSubject(root, tag, root);
    const handedOver = JSON.parse(JSON.stringify(prepared)) as Subject;
    expect(pinFile(handedOver).desktop).toBe(published);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
