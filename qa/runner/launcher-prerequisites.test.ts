import { expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { executeSuite } from "./adapters/suite.ts";
import type { Suite } from "./core/catalog.ts";
import { assessSuite } from "./core/outcome.ts";
import type { Subject } from "./core/subject.ts";

const root = new URL("../../", import.meta.url).pathname;
const id = "chat-cli-starts-review-of-selected-same-category-notes";
const journey = "qa/cli/selected-note-review";

test("QA-4: unavailable database records a blocked verdict and removes the runtime", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qa-prerequisites-"));
  try {
    const checkout = join(dir, "repo");
    const bin = join(dir, "bin");
    await mkdir(bin);
    for (const path of [
      journey,
      "qa/lib",
      "qa/release.py",
      "qa/release-pin.sh",
      "qa/release-public-key.pem",
      "qa/provider-suites/compose-teardown.sh",
    ]) {
      await mkdir(dirname(join(checkout, path)), { recursive: true });
      await cp(join(root, path), join(checkout, path), { recursive: true });
    }
    const init = Bun.spawnSync(
      [
        "bash",
        "-c",
        "git init -q && git add . && git -c user.name=Test -c user.email=test@example.test -c core.hooksPath=/dev/null commit -qm fixture",
      ],
      { cwd: checkout },
    );
    expect(init.exitCode).toBe(0);
    // Release retrieval is external; keep startup, receipt reading and cleanup real.
    await writeFile(
      join(bin, "python3"),
      `#!/bin/bash
case "$1" in
 */release_pin.py) echo 'export QA_PIN_TAG=fixture QA_PIN_COMMIT=fixture QA_PIN_ENGINE_IMAGE=fixture' ;;
 qa/release.py)
 mkdir -p "$QA_RUNTIME/evidence"
 printf fixture > "$QA_RUNTIME/assets/engine_linux_x64"
 digest=$(sha256sum "$QA_RUNTIME/assets/engine_linux_x64" | cut -d ' ' -f1)
 printf '{"product_commit":"fixture","asset_digests":{"engine_linux_x64":"%s"}}' "$digest" > "$QA_RUNTIME/evidence/release.json"
 ;;
 *) exit 91 ;;
esac
`,
      { mode: 0o755 },
    );
    await writeFile(join(bin, "docker"), '#!/bin/bash\necho "Docker unavailable" >&2\nexit 77\n', {
      mode: 0o755,
    });
    const suite: Suite = {
      kind: "launcher",
      platform: "linux-x64",
      subjects: ["main"],
      command: ["bash", `${journey}/local.sh`],
      cases: [id],
      budgetMinutes: 1,
    };
    const execution = await executeSuite("review", suite, {
      journeys: [],
      root: checkout,
      workDir: join(dir, "work"),
      subject: { commit: "fixture", tag: "fixture" } as Subject,
      subjectEnv: {
        PATH: `${bin}:${process.env.PATH}`,
        QA_RUNTIME_PARENT: dir,
        QA_EXTERNAL_DATABASE_URL: "",
        DATABASE_URL: "",
        SUBKIT_COVERAGE_OWNED_DATABASE_URL: "",
        QA_DATABASE_MODE: "",
        QA_OBJECT_STORAGE_MODE: "",
      },
      ports: [0, 0, 0],
      only: [id],
    });
    const result = assessSuite(suite, execution.run);
    expect(result.cases).toHaveLength(1);
    expect(result.cases[0]?.status).toBe("blocked");
    expect(result.cases[0]?.actual).toMatch(/PostgreSQL.*Docker/);
    expect(result.outcome).toBe("blocked");
    expect(execution.run.exitCode).toBe(77);
    expect(
      JSON.parse(await readFile(join(execution.evidenceDir, "result.json"), "utf8")).attempts,
    ).toHaveLength(1);
    expect((await readdir(dir)).filter((name) => name.startsWith("journey-runtime."))).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("launcher cleanup removes copied binaries even when Compose cleanup cannot be verified", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qa-cleanup-"));
  try {
    const runtime = join(dir, "runtime");
    const results = join(dir, "results");
    await mkdir(runtime);
    await mkdir(results);
    await writeFile(join(runtime, "engine_linux_x64"), "copied binary");
    await writeFile(join(runtime, "started"), String(Math.floor(Date.now() / 1000)));
    const run = Bun.spawnSync(
      [
        "bash",
        "-c",
        `set -euo pipefail
source qa/lib/launcher.sh
QA_ENGINE_PID= QA_FIXTURE_PID= QA_DATABASE_MODE=compose QA_OBJECT_STORAGE_MODE=
QA_LAUNCHER_PROJECT=fixture
QA_LAUNCHER_COMPOSE=(false)
docker() { return 77; }
trap qa_launcher_cleanup EXIT
exit 77
`,
      ],
      { cwd: root, env: { ...process.env, QA_RUNTIME: runtime, QA_RESULTS: results } },
    );
    expect(run.exitCode).not.toBe(0);
    expect(await Bun.file(join(runtime, "engine_linux_x64")).exists()).toBe(false);
    expect(
      JSON.parse(await readFile(join(results, "teardown.json"), "utf8")).cleanup_verified,
    ).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

for (const status of ["passed", "failed"]) {
  test(`exit 77 cannot establish a ${status} product verdict`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "qa-exit77-"));
    try {
      const suite: Suite = {
        kind: "launcher",
        platform: "linux-x64",
        subjects: ["main"],
        cases: [id],
        budgetMinutes: 1,
        command: [
          "bash",
          "-c",
          `printf '%s' '${JSON.stringify({ status, engine_log_missing: [], attempts: [{ id, status }] })}' > "$1/result.json"; exit 77`,
          "fixture",
        ],
      };
      const execution = await executeSuite("review", suite, {
        journeys: [],
        root,
        workDir: dir,
        subject: { commit: "fixture", tag: "fixture" } as Subject,
        subjectEnv: {},
        ports: [0, 0, 0],
      });
      expect(assessSuite(suite, execution.run).cases[0]?.status).toBe("inconclusive");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}

test("QA-7: exit 77 retains receipt-suite prerequisite reasons but no product verdict", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qa-receipt77-"));
  try {
    const suite: Suite = {
      kind: "receipt",
      platform: "linux-x64",
      subjects: ["main"],
      cases: ["missing", "old-pass", "old-fail"],
      budgetMinutes: 1,
      command: [
        "bash",
        "-c",
        `printf '%s' '{"cases":[null,{"id":"missing","status":"blocked","reason":"Missing Chromium"},{"id":"old-pass","status":"passed"},{"id":"old-fail","status":"failed"}]}' > "$1/spec-results.json"; exit 77`,
        "fixture",
      ],
    };
    const execution = await executeSuite("budget", suite, {
      journeys: [],
      root,
      workDir: dir,
      subject: { commit: "fixture", tag: "fixture" } as Subject,
      subjectEnv: {},
      ports: [0, 0, 0],
    });
    const result = assessSuite(suite, execution.run);
    expect(result.cases[0]).toMatchObject({ status: "blocked", actual: "Missing Chromium" });
    expect(result.cases.slice(1).map((row) => row.status)).toEqual([
      "inconclusive",
      "inconclusive",
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
for (const status of ["blocked", "passed", "failed"]) {
  test(`receipt suite exit 77 retains only blocked diagnostics: ${status}`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "qa-receipt77-"));
    try {
      const suite: Suite = {
        kind: "receipt",
        platform: "linux-x64",
        subjects: ["main"],
        cases: [id],
        budgetMinutes: 1,
        command: [
          "bash",
          "-c",
          `printf '%s' '${JSON.stringify({ cases: [{ id, status, reason: "Docker unavailable" }] })}' > "$1/spec-results.json"; exit 77`,
          "fixture",
        ],
      };
      const execution = await executeSuite("abort", suite, {
        journeys: [],
        root,
        workDir: dir,
        subject: { commit: "fixture", tag: "fixture" } as Subject,
        subjectEnv: {},
        ports: [0, 0, 0],
      });
      expect(assessSuite(suite, execution.run).cases[0]?.status).toBe(
        status === "blocked" ? "blocked" : "inconclusive",
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
