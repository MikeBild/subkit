import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../..");
const workflow = Bun.YAML.parse(
  readFileSync(join(root, ".github/workflows/journeys.yml"), "utf8"),
) as {
  jobs: { linux: { steps: { run?: string }[]; "runs-on": string } };
};
const linux = workflow.jobs.linux;
const script = linux.steps.map((step) => step.run).join("\n");

test("all three Linux Chromium installs check dependencies before download", () => {
  expect(linux["runs-on"]).toBe("ubuntu-24.04");
  expect(script).not.toContain("install --with-deps chromium");
  for (const prefix of ["qa/", "", "qa/exploratory/clipper-hosted/"]) {
    const cli = `${prefix}node_modules/.bin/playwright`;
    expect(script).toContain(`retry bash scripts/journey-chromium.sh ${cli}`);
  }
});

function probe(stop: string) {
  const result = spawnSync(
    "bash",
    [
      "-c",
      `
    sudo() { echo "sudo $*"; if [[ "$*" == *" $STOP"* ]]; then return 23; fi; }
    playwright() { echo "playwright $*"; if [[ "$*" == "$STOP"* ]]; then return 24; fi; }
    source scripts/journey-chromium.sh playwright
  `,
    ],
    { cwd: root, env: { PATH: process.env.PATH, STOP: stop }, encoding: "utf8" },
  );
  return { status: result.status, calls: result.stdout.trim().split("\n") };
}

test("only the package manager receives Ubuntu source options", () => {
  const { status, calls } = probe("never");
  expect(status).toBe(0);
  expect(calls).toHaveLength(4);
  for (const command of calls.slice(0, 2)) {
    expect(command).toStartWith("sudo apt-get ");
    expect(command).toContain("Dir::Etc::sourcelist=/etc/apt/sources.list.d/ubuntu.sources");
    expect(command).toContain("Dir::Etc::sourceparts=-");
    expect(command).not.toContain("allow-unauthenticated");
  }
  expect(calls[0]).toEndWith(" update");
  expect(calls[0]).toContain("APT::Get::List-Cleanup=false");
  expect(calls[1]).toContain(" install ");
  expect(calls.slice(2)).toEqual([
    "playwright install-deps --dry-run chromium",
    "playwright install chromium",
  ]);
});

test("installation failures cannot be hidden by a later successful step", () => {
  for (const [stop, status, count] of [
    ["update", 23, 1],
    ["install", 23, 2],
    ["install-deps", 24, 3],
    ["install chromium", 24, 4],
  ] as const) {
    const result = probe(stop);
    expect(result.status).toBe(status);
    expect(result.calls).toHaveLength(count);
  }
});
