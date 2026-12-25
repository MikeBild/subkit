import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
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
attention_start_binary 42124 "$PROBE_DIR/engine" > "$PROBE_DIR/engine.env" &
wait $!`,
      ],
      {
        env: {
          ...process.env,
          PROBE_DIR: dir,
          SUBKIT_ALLOW_MOCK: "ambient",
          LEAK: "ambient",
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [stderr, status] = await Promise.all([
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect(status, stderr).toBe(0);
    const env = (await readFile(join(dir, "engine.env"), "utf8"))
      .trim()
      .split("\n");
    expect(env.filter((line) => line.startsWith("SUBKIT_ALLOW_MOCK="))).toEqual(
      ["SUBKIT_ALLOW_MOCK=1"],
    );
    expect(env).toContain("PORT=42124");
    expect(env).toContain("SUBKIT_DEPLOYMENT_MODE=server");
    expect(env).toContain("NODE_ENV=production");
    expect(env).toContain("OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:42000");
    expect(env.some((line) => line.startsWith("LEAK="))).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// A foreground call would exec over the launcher shell and leave `$!` pointing
// elsewhere, so the runtime refuses it.
test("bug #1707: the standalone engine start refuses to run in the foreground", async () => {
  const child = Bun.spawn(
    [
      "bash",
      "-c",
      `source qa/lib/attention-runtime.sh
QA_RUNTIME=/nonexistent/attention-runtime
attention_start_binary 42126 /bin/true
echo "launcher shell kept: $?"`,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  expect(status).toBe(0);
  expect(stdout.trim()).toBe("launcher shell kept: 1");
  expect(stderr).toContain("must run in the background");
});

// Bug #1707 (acceptance round 2): the launcher backgrounds attention_start_binary
// and tracks `$!`. Teardown must stop the real engine behind that PID, not only a
// wrapper shell, or the engine keeps serving after process-teardown.json says 0.
test("bug #1707: teardown stops the long-lived standalone engine the launcher tracks", async () => {
  const dir = await mkdtemp(join(tmpdir(), "attention-teardown-"));
  let probePid = 0;
  try {
    const results = join(dir, "results");
    const engine = join(dir, "engine");
    await writeFile(
      engine,
      `#!/bin/sh\necho $$ > "${dir}/engine.pid"\nexec sleep 60\n`,
    );
    await chmod(engine, 0o755);
    const child = Bun.spawn(
      [
        "bash",
        "-c",
        `set -euo pipefail
source qa/lib/attention-runtime.sh
mkdir -p "$PROBE_DIR/runtime" "$PROBE_DIR/results"
QA_RUNTIME="$PROBE_DIR/runtime" QA_RESULTS="$PROBE_DIR/results" QA_DATABASE_URL=postgres://synthetic
MASTER_KEY=synthetic SUBKIT_BOOTSTRAP_KEY=synthetic QA_DATABASE_MODE=
engine_pid= engine_container= vendor_pid= store_pid=
store_env=(OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:42000)
attention_start_binary 42125 "$PROBE_DIR/engine" > "$PROBE_DIR/engine.log" 2>&1 &
engine_pid=$!
for _ in {1..50}; do [[ -s "$PROBE_DIR/engine.pid" ]] && break; sleep 0.1; done
echo "tracked=$engine_pid"
attention_cleanup`,
      ],
      {
        env: { ...process.env, PROBE_DIR: dir },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [stdout, stderr, status] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    probePid = Number((await readFile(join(dir, "engine.pid"), "utf8")).trim());
    expect(probePid).toBeGreaterThan(0);
    expect(stdout.trim()).toBe(`tracked=${probePid}`);
    expect(status, stderr).toBe(0);
    expect(
      JSON.parse(
        await readFile(join(results, "process-teardown.json"), "utf8"),
      ),
    ).toEqual({
      remaining_processes: 0,
    });
    expect(isAlive(probePid)).toBe(false);
  } finally {
    if (probePid > 0 && isAlive(probePid)) process.kill(probePid, "SIGKILL");
    await rm(dir, { recursive: true, force: true });
  }
});

// A zombie has already exited; only a running or sleeping process still serves.
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return (
      stat.slice(stat.lastIndexOf(")") + 2, stat.lastIndexOf(")") + 3) !== "Z"
    );
  } catch {
    return false;
  }
}
