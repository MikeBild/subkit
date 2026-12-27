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
