import { expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "../..");

test("bug #1786: cli-engine-alignment resolves both releases without a Desktop build", async () => {
  const dir = await mkdtemp(join(tmpdir(), "engine-alignment-"));
  try {
    const bin = join(dir, "bin");
    const calls = join(dir, "calls");
    await mkdir(bin);
    // Stands in for the network: names the previous release and records each resolver call.
    await writeFile(
      join(bin, "python3"),
      `#!/usr/bin/env bash
set -euo pipefail
if [[ "$*" == "- v1.2.3" ]]; then echo v1.2.2; fi
if [[ "$1" == qa/release.py ]]; then
  echo "\${*:2}" >> "${calls}"
  mkdir -p "$QA_RUNTIME/evidence"
  echo '{}' > "$QA_RUNTIME/evidence/release.json"
fi
`,
    );
    await chmod(join(bin, "python3"), 0o755);
    const run = Bun.spawnSync(["bash", "qa/cli/engine-alignment-managed.sh", join(dir, "out")], {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        QA_RELEASE: "{}",
        QA_RELEASE_TAG: "v1.2.3",
        QA_RUNTIME: join(dir, "runtime"),
      },
    });
    expect(run.exitCode, run.stderr.toString()).toBe(0);
    expect((await readFile(calls, "utf8")).trim().split("\n")).toEqual([
      "resolve-tag v1.2.3",
      "resolve-tag v1.2.2",
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
