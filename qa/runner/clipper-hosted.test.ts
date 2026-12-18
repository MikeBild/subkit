import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../..");
const launcher = readFileSync(join(root, "qa/exploratory/clipper-nightly/run.sh"), "utf8");

test("Clipper stops before setup outside hosted Linux", () => {
  const end = launcher.indexOf("for tool in");
  expect(end).toBeGreaterThan(0);
  const guard = launcher.slice(0, end);
  for (const [environment, os, expected] of [
    ["self-hosted", "Linux", 77],
    ["github-hosted", "macOS", 77],
    ["github-hosted", "Linux", 0],
  ] as const) {
    const run = Bun.spawnSync(["bash", "-c", guard], {
      env: { RUNNER_ENVIRONMENT: environment, RUNNER_OS: os },
    });
    expect(run.exitCode).toBe(expected);
  }
});

test("only fixture startup and the hosted browser receive their respective opt-ins", () => {
  const lines = launcher.split("\n");
  const up = lines.find((line) => line.includes(" up -d --wait"));
  const suite = lines.find((line) =>
    line.includes("node qa/exploratory/clipper-nightly/suite.mjs"),
  );
  if (!up || !suite) throw Error("missing launch command");
  expect(launcher.indexOf(up)).toBeGreaterThan(
    launcher.indexOf('prerequisite "needs a disposable'),
  );
  expect(launcher.indexOf(suite)).toBeGreaterThan(launcher.indexOf(up));
  expect(launcher.match(/SUBKIT_ALLOW_MOCK=/g)).toHaveLength(1);
  expect(launcher.match(/QA_CLIPPER_IPV6_ISOLATION=/g)).toHaveLength(1);
  const run = Bun.spawnSync(
    [
      "bash",
      "-c",
      `
    set -eu
    compose=(observe)
    observe() { echo "$SUBKIT_ALLOW_MOCK:$QA_CLIPPER_IPV6_ISOLATION"; }
    timeout() { observe; }
    ${up.split(" >")[0]}
    ${suite}
    observe
  `,
    ],
    { env: { SUBKIT_ALLOW_MOCK: "off", QA_CLIPPER_IPV6_ISOLATION: "off" } },
  );
  expect(run.exitCode).toBe(0);
  expect(run.stdout.toString().trim().split("\n")).toEqual(["1:off", "off:ip6tables", "off:off"]);
});

test("the Clipper runner installs certutil for the disposable browser profile", () => {
  const yaml = readFileSync(join(root, ".github/workflows/journeys.yml"), "utf8");
  const step = yaml.split("name: Install Web Clipper desktop tools")[1]?.split("\n      - ")[0];
  expect(step).toContain("libnss3-tools");
});
