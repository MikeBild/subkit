import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Bug #1665: release runs resolve their subject seconds after publication, before the Desktop
// assets exist. The Stripe and Google Chat launchers resolved again later and demanded an exact
// match, so every run that started after the Desktop upload blocked without naming a field.

const root = join(import.meta.dir, "../..");
const helper = join(root, "qa/lib/release_provenance.py");

const runner = {
  release_id: 101,
  tag: "v14.18.7",
  published_at: "2026-12-21T17:23:05Z",
  product_commit: "a".repeat(40),
  version: "14.18.7",
  engine_image: `ghcr.io/mikebild/subkit-engine:14.18.7@sha256:${"b".repeat(64)}`,
  engine_linux_amd64_digest: `sha256:${"c".repeat(64)}`,
  engine_config_digest: `sha256:${"d".repeat(64)}`,
  asset_digests: {
    "docker-compose.yml": `sha256:${"1".repeat(64)}`,
    engine_linux_x64: `sha256:${"2".repeat(64)}`,
  },
  asset_sizes: { "docker-compose.yml": 900, engine_linux_x64: 7000 },
  subject: "release",
};

const scratch: string[] = [];
afterEach(async () => {
  for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function check(resolved: Record<string, unknown>) {
  const dir = await mkdtemp(join(tmpdir(), "release-provenance-"));
  scratch.push(dir);
  const output = join(dir, "release-output");
  await writeFile(output, `other=1\nrelease=${JSON.stringify(resolved)}\n`);
  const proc = Bun.spawnSync(["python3", "-I", helper, output], {
    env: { ...process.env, QA_RELEASE: JSON.stringify(runner) },
  });
  return { code: proc.exitCode, stderr: proc.stderr.toString() };
}

describe("release provenance check", () => {
  test("accepts the same release", async () => {
    expect((await check(runner)).code).toBe(0);
  });

  test("accepts Desktop assets published after the runner resolved the subject", async () => {
    const result = await check({
      ...runner,
      asset_digests: {
        ...runner.asset_digests,
        "SHA256SUMS-desktop": `sha256:${"3".repeat(64)}`,
        "latest-mac.yml": `sha256:${"4".repeat(64)}`,
      },
      asset_sizes: { ...runner.asset_sizes, "SHA256SUMS-desktop": 300, "latest-mac.yml": 400 },
    });
    expect(result).toEqual({ code: 0, stderr: "" });
  });

  test("names a changed commit", async () => {
    const result = await check({ ...runner, product_commit: "e".repeat(40) });
    expect(result.code).toBe(1);
    expect(result.stderr.trim()).toBe("differing fields: product_commit");
  });

  test("names a changed or missing asset the runner knew", async () => {
    const result = await check({
      ...runner,
      asset_digests: { "docker-compose.yml": `sha256:${"9".repeat(64)}` },
    });
    expect(result.code).toBe(1);
    expect(result.stderr.trim()).toBe(
      "differing fields: asset_digests.docker-compose.yml, asset_digests.engine_linux_x64",
    );
  });

  test("names a field the runner never saw", async () => {
    const result = await check({ ...runner, artifact_scope: "native-macos" });
    expect(result.stderr.trim()).toBe("differing fields: artifact_scope");
  });

  test("both launchers use the shared check", async () => {
    for (const launcher of ["recipes-stripe", "google-chat-setup"]) {
      const script = await readFile(join(root, "qa/exploratory", launcher, "run.sh"), "utf8");
      expect(script).toContain("qa/lib/release_provenance.py");
      expect(script).not.toContain('!= json.loads(os.environ["QA_RELEASE"])');
    }
  });
});
