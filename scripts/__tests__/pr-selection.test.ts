import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const workflow = readFileSync(
  join(import.meta.dir, "../../.github/workflows/pr-check.yml"),
  "utf8",
);
const select = "Select this shard of the affected tests";
const coverage = "Coverage floor of the changed source files";

function run(step: string, fixture: string) {
  const block = workflow
    .split(`- name: ${step}\n`)[1]!
    .split("      - name:")[0]!
    .split("run: |\n")[1]!;
  const cwd = mkdtempSync(join(tmpdir(), "pr-select-"));
  try {
    const result = Bun.spawnSync(["bash", "-e", "-c", `${fixture}\n${block}`], {
      cwd,
      env: { ...process.env, BASE_REV: "base", SHARD: "2" },
    });
    const output = join(cwd, step === select ? "affected.txt" : "arguments");
    return {
      exit: result.exitCode,
      lines: existsSync(output) ? readFileSync(output, "utf8").trim().split("\n") : [],
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("a failed graph walk cannot publish a partial selection", () => {
  const result = run(select, "bun() { echo partial.test.ts; return 23; }\ngit() { return 1; }");
  expect(result.exit).toBe(23);
  expect(result.lines).toEqual([]);
});

test("a failed repository scan stops selection", () => {
  expect(
    run(select, "bun() { echo a.test.ts; }\ngit() { echo partial.test.ts; return 128; }").exit,
  ).not.toBe(0);
});

test("no graph matches and no scan matches retain both mandatory tests", () => {
  const result = run(select, "bun() { echo helper.ts; }\ngit() { return 1; }");
  expect(result.exit).toBe(0);
  expect(result.lines).toEqual([
    "apps/engine/src/http/routes/cockpit-events.test.ts",
    "apps/engine/src/notifications/cockpit-push-attention.test.ts",
  ]);
});

test("graph, scan and Docker tests remain in the deduplicated selection", () => {
  const result = run(
    select,
    "bun() { echo a.test.tsx; echo b.docker.test.ts; }\ngit() { echo a.test.tsx; echo c.test.ts; }",
  );
  expect(result.exit).toBe(0);
  expect(result.lines).toHaveLength(5);
  for (const file of ["a.test.tsx", "b.docker.test.ts", "c.test.ts"])
    expect(result.lines).toContain(file);
});

const record = 'bun() { echo "$*" > arguments; }\n';
test("a failed diff cannot skip or narrow coverage", () => {
  const result = run(coverage, `${record}git() { echo apps/one.ts; return 128; }`);
  expect(result.exit).toBe(128);
  expect(result.lines).toEqual([]);
});

test("coverage omits tests and accepts an empty source list", () => {
  expect(run(coverage, `${record}git() { echo apps/one.test.ts; }`)).toEqual({
    exit: 0,
    lines: [],
  });
  expect(run(coverage, `${record}git() { echo apps/one.test.ts; echo packages/two.ts; }`)).toEqual({
    exit: 0,
    lines: ["apps/engine/scripts/check-coverage-floor.ts --changed-files packages/two.ts"],
  });
});
