import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const REPO = path.resolve(import.meta.dir, "../..");
const read = (rel: string) => readFileSync(path.join(REPO, rel), "utf8");

describe("bug #1582: the factory affected check fits a build budget", () => {
  const setup = JSON.parse(read(".factory/setup.json")) as { checks: Record<string, string> };
  const affected = setup.checks.affected ?? "";

  test("the affected check walks the runtime import graph two levels deep", () => {
    expect(affected).toContain("bun scripts/affected-tests.ts --depth 2 ");
    expect(affected).not.toContain("--depth 3");
  });

  test("a wide change runs its direct tests only, so the check fits an acceptance run", () => {
    expect(affected).toContain("--direct-from 800 ");
    expect(read("scripts/affected-tests.ts")).toContain("selectWithinBudget(");
    expect(read("scripts/affected-tests.md")).toContain("--direct-from 800");
  });

  test("bug #1789: two tests run at the same time, so the check fits the memory of a factory job", () => {
    expect(affected).toContain("--workers 2 ");
    expect(read("scripts/affected-tests.md")).toContain("--workers 2");
  });

  test("the depth choice, the type-only rule and the Docker skip are documented next to the script", () => {
    const doc = read("scripts/affected-tests.md");
    expect(doc).toContain("--depth 2");
    expect(doc).toContain("import type");
    expect(doc).toContain(".d.ts");
    expect(doc).toContain("*.docker.test.ts");
    expect(doc).toContain("SKIP_DOCKER=1");
    expect(doc).toContain("docker info");
    expect(doc).toContain("selectRuntimeAffected");
  });

  test("the script selects with the runtime rule, so type-only importers are not read as text", () => {
    const script = read("scripts/affected-tests.ts");
    expect(script).toContain("selectRuntimeAffected({");
    expect(script).not.toContain("selectAffected({");
  });

  test("bug #1621: each test runs from the working directory testInvocation picks", () => {
    expect(read("scripts/affected-tests.ts")).toContain("runAffectedTest(REPO, file)");
    expect(read("scripts/lib/affected-test-run.ts")).toContain("testInvocation(file)");
  });
});

describe("bug #1787: the factory compares changed files with their own coverage floor", () => {
  const setup = JSON.parse(read(".factory/setup.json")) as { checks: Record<string, string> };
  const coverage = (git: string) =>
    Bun.spawnSync(["sh", "-c", `bun() { echo "bun $*"; }\n${git}\n${setup.checks.coverage}`]);
  const diff = (body: string) => `git() { if [ "$1" = diff ]; then ${body}; fi; }`;

  test("the changed sources go to the floor check of single files", () => {
    const result = coverage(diff("echo apps/one.ts; echo packages/two.ts"));
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString().trim()).toBe(
      "bun apps/engine/scripts/check-coverage-floor.ts --changed-file-floors apps/one.ts packages/two.ts",
    );
  });

  test("no changed source passes and a failed diff fails", () => {
    const none = coverage(diff(":"));
    expect([none.exitCode, none.stdout.toString()]).toEqual([0, ""]);
    expect(coverage(diff("echo apps/one.ts; return 128")).exitCode).toBe(128);
  });

  test("the affected check installs the desktop dependencies its scan tests need", () => {
    expect(setup.checks.affected).toContain(
      "(cd apps/desktop && bun install --frozen-lockfile) && ",
    );
  });
});
