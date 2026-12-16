import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string) => readFileSync(join(import.meta.dir, "../..", file), "utf8");

test("only the CLI support engine selects the mock baseline provider", () => {
  const local = "qa/exploratory/cli-support/compose.yml";
  const script = read("qa/exploratory/cli-support/run.sh");
  expect(script).toContain(`-f qa/exploratory/notifications/compose.yml -f ${local})`);
  expect(Bun.YAML.parse(read(local))).toEqual({
    services: { engine: { environment: { LLM_PROVIDER: "mock" } } },
  });
  expect(script).toContain(`SUBKIT_ALLOW_MOCK=1 "\${compose[@]}" up`);
  expect(read("qa/exploratory/notifications/compose.yml")).not.toContain("LLM_PROVIDER");
});

test("CLI support shards install a real recorder tool before doctor checks its presence", () => {
  type Step = { name: string; if?: string; run?: string };
  const flow = Bun.YAML.parse(read(".github/workflows/journeys.yml")) as {
    jobs: { linux: { steps: Step[] } };
  };
  const steps = flow.jobs.linux.steps;
  const installs = steps.filter((s) => s.run?.includes("install -y -qq sox"));
  expect(installs).toHaveLength(1);
  const step = installs[0];
  expect(step?.if).toBe(`\${{ contains(format(',{0},', matrix.suites), ',cli-support,') }}`);
  expect(step?.run).toContain("sox --version");
  expect(steps.indexOf(step as Step)).toBeLessThan(
    steps.findIndex((s) => s.run?.includes("bun qa/runner/cli.ts run ")),
  );
});
