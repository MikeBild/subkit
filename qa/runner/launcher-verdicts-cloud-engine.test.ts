import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const journey = join(root, "qa/exploratory/cloud-member-is-refused-local-connectors");
const made: string[] = [];
afterEach(() => {
  for (const path of made.splice(0)) rmSync(path, { recursive: true, force: true });
});

function failedStart(log: string) {
  const dir = mkdtempSync(join(tmpdir(), "cloud-engine-"));
  made.push(dir);
  for (const name of ["bin", "results", "runtime"]) mkdirSync(join(dir, name));
  writeFileSync(join(dir, "engine.log"), log);
  writeFileSync(
    join(dir, "bin/docker"),
    `#!/bin/sh
case " $* " in
  *" up "*) exit 1 ;;
  *" logs "*) cat "${join(dir, "engine.log")}" ;;
esac
`,
    { mode: 0o755 },
  );
  const run = spawnSync(
    "bash",
    [
      "-c",
      `set -euo pipefail
source qa/lib/launcher.sh
QA_LAUNCHER_COMPOSE=(docker compose) QA_PIN_ENGINE_IMAGE=synthetic
qa_launcher_start_docker_engine`,
    ],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${join(dir, "bin")}:${process.env.PATH}`,
        QA_RESULTS: join(dir, "results"),
        QA_RUNTIME: join(dir, "runtime"),
        MASTER_KEY: "synthetic-master",
      },
    },
  );
  expect(run.status, run.stderr).toBe(1);
  return JSON.parse(readFileSync(join(dir, "results/runner.json"), "utf8")).error as string;
}

test("the Engine can replace its configuration file", () => {
  const overlay = Bun.YAML.parse(readFileSync(join(journey, "compose.yml"), "utf8")) as {
    services: {
      engine: { volumes: string[]; configs?: unknown; environment: Record<string, string> };
    };
  };
  const { volumes, configs, environment } = overlay.services.engine;
  const config = environment.SUBKIT_CONFIG ?? "";
  expect(configs).toBeUndefined();
  expect(volumes.map((volume) => volume.split(":").slice(1).join(":"))).toEqual([dirname(config)]);
});

test("the launcher hands the Engine user a writable copy of the configuration", () => {
  const launcher = readFileSync(join(journey, "local.sh"), "utf8");
  const setup = launcher.match(/^export QA_ENGINE_CONFIG_DIR[\s\S]*?(?=^QA_LAUNCHER_COMPOSE)/m);
  const dir = mkdtempSync(join(tmpdir(), "cloud-config-"));
  made.push(dir);
  const run = spawnSync(
    "bash",
    [
      "-c",
      `set -eu; umask 077\n${setup?.[0]}\nls -ld "$QA_ENGINE_CONFIG_DIR" "$QA_ENGINE_CONFIG_DIR"/*`,
    ],
    { encoding: "utf8", env: { ...process.env, QA_RUNTIME: dir, QA_JOURNEY_DIR: journey } },
  );
  expect(run.status, run.stderr).toBe(0);
  const [directory, file] = run.stdout.trim().split("\n");
  expect(directory).toStartWith("drwxrwxrwx");
  expect(file).toStartWith("-rw-r--r--");
  expect(readFileSync(join(dir, "engine-config/subkit.config.json"), "utf8")).toBe(
    readFileSync(join(journey, "engine-config.json"), "utf8"),
  );
});

test("a failed Engine start records the Engine's own boot error without secrets", () => {
  const error = failedStart(
    [
      "plain start line",
      JSON.stringify({
        level: "fatal",
        action: "boot.failed",
        error: "EBUSY: rename synthetic-master",
        phase: "config",
      }),
      JSON.stringify({ level: "error", action: "shutdown.late", error: "later" }),
    ].join("\n"),
  );
  expect(error).toStartWith("engine start: the Engine container did not become ready");
  expect(error).toContain("boot.failed | config | EBUSY: rename [redacted]");
});

test("a failed Engine start without a readable boot error still names the step", () => {
  expect(failedStart("nothing structured\n")).toContain("no boot error in its log");
});
