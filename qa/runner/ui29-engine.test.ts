import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The real engine.sh, with a small HTTP server in place of the Engine and a scripted journey.
let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ui29-engine-"));
  await writeFile(
    join(dir, "engine.cjs"),
    `const fs = require('fs'), path = require('path');
const root = process.env.OBJECT_STORAGE_ROOT;
const log = row => fs.writeSync(1, JSON.stringify(row) + '\\n');
log({ action: 'boot', root, secret: process.env.FIXTURE_SECRET, argument: process.argv[2], cwd: process.cwd() });
if (!fs.existsSync(path.dirname(root))) { log({ event: 'preflight.refused' }); process.exit(3); }
process.stdin.once('data', line => log({ action: 'launch', line: String(line) }));
process.on('SIGTERM', () => { if (process.env.FIXTURE_DEAF) return; log({ action: 'shutdown.complete' }); process.exit(0); });
require('http').createServer((_, res) => res.end('ok')).listen(Number(process.env.PORT), '127.0.0.1');
`,
  );
  await writeFile(
    join(dir, "journey.mjs"),
    `import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const replies = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const seen = [];
for (const request of JSON.parse(process.env.REQUESTS)) {
  process.stdout.write(request + '\\n');
  seen.push(JSON.parse((await replies.next()).value));
}
writeFileSync(process.env.SEEN, JSON.stringify(seen));
process.exit(Number(process.env.JOURNEY_EXIT ?? 0));
`,
  );
});
afterAll(() => rm(dir, { recursive: true, force: true }));

async function serve(requests: string[], extra: Record<string, string> = {}) {
  const runtime = await mkdtemp(join(dir, "run-"));
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = probe;
  await probe.stop(true);
  const child = Bun.spawn(
    [
      "bash",
      "-c",
      `set -euo pipefail
source qa/cli/ui29/engine.sh
printf synthetic > "$QA_LOCAL_LAUNCH"
mkfifo "$QA_RUNTIME/launcher.stdin"
exec 9<>"$QA_RUNTIME/launcher.stdin"
(cd "$QA_RUNTIME"; exec env -i PATH="$PATH" PORT="$PORT" FIXTURE_SECRET=kept FIXTURE_DEAF="$FIXTURE_DEAF" OBJECT_STORAGE_ROOT="$QA_RUNTIME/objects" node "$FIXTURE/engine.cjs" original) <"$QA_RUNTIME/launcher.stdin" 9>&- >"$QA_RUNTIME/engine.raw" 2>&1 &
QA_ENGINE_PID=$!
printf '{"launch_secret":"synthetic"}\\n' >&9
trap '[[ -z "$QA_ENGINE_PID" ]] || kill -KILL "$QA_ENGINE_PID"' EXIT
for _ in {1..100}; do curl -fsS "$QA_BASE/ready" >/dev/null 2>&1 && break; sleep .05; done
ui29_engine_remember
ui29_serve_engine node "$FIXTURE/journey.mjs"
echo "left:\${QA_ENGINE_PID:-none}"`,
    ],
    {
      env: {
        ...process.env,
        QA_RUNTIME: runtime,
        QA_LOCAL_LAUNCH: join(runtime, "secret"),
        QA_BASE: `http://127.0.0.1:${port}`,
        PORT: String(port),
        FIXTURE: dir,
        FIXTURE_DEAF: "",
        REQUESTS: JSON.stringify(requests.map((line) => line.replace("$RUNTIME", runtime))),
        SEEN: join(runtime, "seen.json"),
        ...extra,
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [status, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  const seen = await Bun.file(join(runtime, "seen.json")).json();
  const log = (await Bun.file(join(runtime, "engine.raw")).text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  return { status, stdout, stderr, seen, log, runtime };
}

test("AC-1/AC-2: stop reports the Engine's own exit code and start brings up a new process with the same inputs", async () => {
  const { status, stderr, seen, log, runtime } = await serve(["stop", "start"]);
  expect(status, stderr).toBe(0);
  expect(seen[0]).toMatchObject({ exit: 0, forced: false });
  expect(seen[1]).toMatchObject({ ready: true, exit: null });
  expect(seen[1].pid).not.toBe(seen[0].pid);
  const boots = log.filter((row) => row.action === "boot");
  const boot = {
    action: "boot",
    root: join(runtime, "objects"),
    secret: "kept",
    argument: "original",
    cwd: runtime,
  };
  expect(boots).toEqual([boot, boot]);
  const launch = { action: "launch", line: '{"launch_secret":"synthetic"}\n' };
  expect(log.filter((row) => row.action === "launch")).toEqual([launch, launch]);
});

test("AC-3: a start with another root replaces only that root, reports the refusal and the next start corrects it", async () => {
  const { status, stderr, seen, log, runtime } = await serve([
    "stop",
    "start $RUNTIME/missing parent/objects",
    "start",
  ]);
  expect(status, stderr).toBe(0);
  expect(seen[1]).toMatchObject({ ready: false, exit: 3 });
  expect(seen[2]).toMatchObject({ ready: true, exit: null });
  const boots = log.filter((row) => row.action === "boot");
  expect(boots.map((row) => row.root)).toEqual([
    join(runtime, "objects"),
    join(runtime, "missing parent/objects"),
    join(runtime, "objects"),
  ]);
  expect(boots[1]).toMatchObject({ secret: "kept", argument: "original", cwd: runtime });
});

test("AC-1: an Engine that ignores SIGTERM is killed after the limit and reported as forced", async () => {
  const { status, stderr, stdout, seen } = await serve(["stop"], {
    FIXTURE_DEAF: "1",
    UI29_STOP_SECONDS: "1",
  });
  expect(status, stderr).toBe(0);
  expect(seen[0]).toMatchObject({ exit: 137, forced: true });
  expect(stdout).toContain("left:none");
});

test("a start ends an Engine that still runs, so a hung one never stays behind", async () => {
  const { status, stderr, seen, log } = await serve(["start", "stop"]);
  expect(status, stderr).toBe(0);
  expect(seen[0]).toMatchObject({ ready: true, exit: null });
  expect(seen[1].pid).toBe(seen[0].pid);
  expect(log.map((row) => row.action).filter((action) => action !== "launch")).toEqual([
    "boot",
    "shutdown.complete",
    "boot",
    "shutdown.complete",
  ]);
});

test("a journey that fails fails the launcher", async () => {
  expect((await serve([], { JOURNEY_EXIT: "5" })).status).toBe(5);
});
