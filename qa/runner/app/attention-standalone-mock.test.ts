import { expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Bug #1707: without Docker the attention launchers start the signed standalone
// binary. Bootstrap asks for the mock provider there too, so that engine must
// carry the same mock opt-in as the Docker image launch.
test("bug #1707: the standalone attention engine starts with the mock opt-in in a clean environment", async () => {
  const dir = await mkdtemp(join(tmpdir(), "attention-standalone-"));
  try {
    const engine = join(dir, "engine");
    await writeFile(engine, "#!/bin/sh\nprintenv\n");
    await chmod(engine, 0o755);
    const child = Bun.spawn(
      [
        "bash",
        "-c",
        `set -euo pipefail
source qa/lib/attention-runtime.sh
QA_RUNTIME="$PROBE_DIR" QA_DATABASE_URL=postgres://synthetic MASTER_KEY=synthetic SUBKIT_BOOTSTRAP_KEY=synthetic
store_env=(OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:42000)
attention_start_binary 42124 "$PROBE_DIR/engine" > "$PROBE_DIR/engine.env"`,
      ],
      {
        env: { ...process.env, PROBE_DIR: dir, SUBKIT_ALLOW_MOCK: "ambient", LEAK: "ambient" },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [stderr, status] = await Promise.all([new Response(child.stderr).text(), child.exited]);
    expect(status, stderr).toBe(0);
    const env = (await readFile(join(dir, "engine.env"), "utf8")).trim().split("\n");
    expect(env.filter((line) => line.startsWith("SUBKIT_ALLOW_MOCK="))).toEqual([
      "SUBKIT_ALLOW_MOCK=1",
    ]);
    expect(env).toContain("PORT=42124");
    expect(env).toContain("SUBKIT_DEPLOYMENT_MODE=server");
    expect(env).toContain("NODE_ENV=production");
    expect(env).toContain("OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:42000");
    expect(env.some((line) => line.startsWith("LEAK="))).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
