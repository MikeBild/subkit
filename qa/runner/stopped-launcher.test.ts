import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// The launchers below run for real. Only what this machine cannot provide is replaced: the release
// download, the release pin of the runner, Docker and the Engine.
const ROOT = resolve(import.meta.dir, "../..");
const VERSION = "14.21.0";
const TAG = `v${VERSION}`;
const COMPOSE_ERROR = "dependency failed to start: container object-store exited (1)";
const ENGINE_ERROR = "connect ECONNREFUSED 127.0.0.1:5432";
// An Engine that cannot boot logs the reason as its fatal event and then still shuts down.
const ENGINE_LOG = [
  { level: "fatal", action: "boot.failed", msg: "engine failed to boot", error: ENGINE_ERROR },
  { level: "error", action: "shutdown.error", msg: "error during shutdown" },
]
  .map((event) => JSON.stringify(event))
  .join("\n");

const STAND_INS: Readonly<Record<string, string>> = {
  docker: `#!/bin/bash
if [[ "$STOP_AT" == compose && " $* " == *" up "* ]]; then echo '${COMPOSE_ERROR}' >&2; exit 1; fi
`,
  curl: `#!/bin/bash
target=
for ((i = 1; i <= $#; i++)); do
  if [[ "\${!i}" == -o ]]; then next=$((i + 1)); target=\${!next}; fi
  if [[ "\${!i}" == http* ]]; then url=\${!i}; fi
done
if [[ "$url" == http://127.0.0.1* && "$STOP_AT" == journey ]]; then echo '{"version":"${VERSION}"}'; exit; fi
if [[ "$url" == http://127.0.0.1* ]]; then echo "curl: (7) Failed to connect" >&2; exit 7; fi
if [[ -f "$RELEASE_ASSETS/\${url##*/}" ]]; then cp "$RELEASE_ASSETS/\${url##*/}" "$target"; else echo '{}' > "$target"; fi
`,
};

const PIN = `export QA_PIN_TAG=${TAG} QA_PIN_RELEASE_JSON={} QA_PIN_ENGINE_IMAGE=fixture`;

const ASSETS: Readonly<Record<string, string>> = {
  "docker-compose.yml": "services: {}\n",
  engine_linux_x64: `#!/bin/bash\n[[ "$PATH" == *:ready-engine ]] && exec sleep 60\necho '${ENGINE_LOG}'\nexit 1\n`,
  "subkit-linux-x64": `#!/bin/bash\necho ${VERSION}\n`,
};

let dir = "";
let env: NodeJS.ProcessEnv = {};

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "stopped-launcher-"));
  const [bin, assets] = [join(dir, "bin"), join(dir, "assets")];
  mkdirSync(bin);
  mkdirSync(assets);
  for (const [name, script] of Object.entries(STAND_INS)) {
    writeFileSync(join(bin, name), script);
    chmodSync(join(bin, name), 0o755);
  }
  writeFileSync(
    join(bin, "python3"),
    `#!/bin/bash
if [[ "$1" == */release_pin.py ]]; then echo '${PIN}'; exit; fi
exec "${Bun.which("python3")}" "$@"
`,
  );
  chmodSync(join(bin, "python3"), 0o755);
  const digests: Record<string, string> = {};
  for (const [name, content] of Object.entries(ASSETS)) {
    writeFileSync(join(assets, name), content);
    digests[name] = createHash("sha256").update(content).digest("hex");
  }
  const sums = join(assets, "SHA256SUMS");
  writeFileSync(
    sums,
    Object.entries(digests)
      .map(([name, digest]) => `${digest}  ${name}\n`)
      .join(""),
  );
  const [key, publicKey] = [join(dir, "key.pem"), join(dir, "public.pem")];
  const openssl = (...args: string[]) => execFileSync("openssl", args, { stdio: "ignore" });
  openssl("genpkey", "-algorithm", "ed25519", "-out", key);
  openssl("pkey", "-in", key, "-pubout", "-out", publicKey);
  openssl("pkeyutl", "-sign", "-inkey", key, "-rawin", "-in", sums, "-out", `${sums}.sig`);
  const release = {
    subject: "main",
    assets_dir: assets,
    release_id: 1,
    tag: TAG,
    version: VERSION,
    product_commit: "0".repeat(40),
    engine_image: "mikebild/subkit:fixture",
    asset_digests: Object.fromEntries(
      Object.entries(digests).map(([name, digest]) => [name, `sha256:${digest}`]),
    ),
  };
  writeFileSync(join(dir, "subject.json"), JSON.stringify(release));
  env = {
    HOME: process.env.HOME,
    PATH: `${bin}:${process.env.PATH}`,
    RELEASE_ASSETS: assets,
    QA_SUBJECT: join(dir, "subject.json"),
    QA_RELEASE: JSON.stringify(release),
    QA_RELEASE_TAG: TAG,
    QA_RELEASE_PUBLIC_KEY: publicKey,
    QA_CHROMIUM_EXECUTABLE: "/bin/true",
    QA_PLAYWRIGHT_MODULE: "node:fs",
  };
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Row = { readonly id: string; readonly status: string; readonly actual: string };

async function receipt(
  suite: string,
  stopAt: string,
  extra: NodeJS.ProcessEnv = {},
): Promise<readonly Row[]> {
  const runtime = join(dir, `${suite}-${stopAt}`);
  const output = join(runtime, "evidence");
  mkdirSync(output, { recursive: true });
  const command =
    suite === "task-budget"
      ? ["qa/task-budget/run.sh", output]
      : ["qa/cloud/first-party-managed.sh", suite, output];
  const child = spawn("bash", command, {
    cwd: ROOT,
    env: { ...env, STOP_AT: stopAt, QA_RUNTIME: runtime, QA_RESULTS: output, ...extra },
    stdio: ["ignore", "ignore", "pipe"],
  });
  const stderr: string[] = [];
  child.stderr.on("data", (chunk) => stderr.push(String(chunk)));
  const code = await new Promise((done) => child.on("close", done));
  expect(code, stderr.join("")).not.toBe(0);
  return JSON.parse(readFileSync(join(output, "spec-results.json"), "utf8")).cases;
}

// One suite for each launcher of the suites in #1799.
const SUITES = [
  "task-budget",
  "branding",
  "keyboard-cockpit",
  "operator-remediation",
  "task-personas-handoff",
  "held-airtable-graph",
  "chat-consent",
  "skill-candidate-bulk",
  "file-data-management",
  "scheduler-calendar",
  "connector-maintenance",
];
const linuxTest = test.skipIf(process.platform !== "linux");

for (const suite of SUITES) {
  linuxTest(
    `bug #1799: ${suite} names the object store that did not start`,
    async () => {
      const cases = await receipt(suite, "compose");
      expect(cases.length).toBeGreaterThan(0);
      for (const row of cases)
        expect(row).toMatchObject({
          status: "inconclusive",
          actual: `Stopped at compose-dependencies: ${COMPOSE_ERROR}`,
        });
    },
    30_000,
  );

  // Compose starts the Engine of connector-maintenance together with its dependencies.
  if (suite === "connector-maintenance") continue;
  linuxTest(
    `bug #1799: ${suite} names the Engine that exited before it was ready`,
    async () => {
      const cases = await receipt(suite, "engine");
      expect(cases.length).toBeGreaterThan(0);
      for (const row of cases) {
        expect(row.status).toBe("inconclusive");
        expect(row.actual).toStartWith("Stopped at engine-readiness: ");
        expect(row.actual).toContain(ENGINE_ERROR);
      }
    },
    30_000,
  );
}

// The browser module cannot open a browser here, so every journey stops at its first step.
for (const suite of SUITES.filter((name) => name !== "connector-maintenance"))
  linuxTest(
    `bug #1799: ${suite} names a stop inside its journey, not its launcher`,
    async () => {
      const cases = await receipt(suite, "journey", { PATH: `${env.PATH}:ready-engine` });
      const launcher = join(dir, `${suite}-journey`, "evidence", "launcher.json");
      expect(JSON.parse(readFileSync(launcher, "utf8")).last_stage).toBe("journey");
      expect(cases.length).toBeGreaterThan(0);
      for (const row of cases) {
        expect(row.status).toBe("inconclusive");
        expect(row.actual).not.toContain("The launcher ended without an error message");
      }
    },
    30_000,
  );

// A prerequisite this machine lacks: the variable that hides it, the stage and the message.
const PREREQUISITES = [
  [
    "QA_CHROMIUM_EXECUTABLE",
    "release",
    "task-budget requires an executable Chromium at QA_CHROMIUM_EXECUTABLE",
  ],
  [
    "QA_PLAYWRIGHT_MODULE",
    "prerequisites",
    "task-budget requires Playwright; run npm ci --prefix qa",
  ],
] as const;

for (const [variable, stage, message] of PREREQUISITES)
  linuxTest(
    `bug #1799: task-budget without ${variable} is blocked and says why`,
    async () => {
      const cases = await receipt("task-budget", variable, { [variable]: join(dir, "missing") });
      expect(cases.length).toBeGreaterThan(0);
      for (const row of cases)
        expect(row).toMatchObject({
          status: "blocked",
          actual: `Stopped at ${stage}: ${message}`,
        });
    },
    30_000,
  );
