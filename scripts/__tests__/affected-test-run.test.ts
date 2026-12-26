import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { runAffectedTest } from "../lib/affected-test-run.ts";

let fixture: string | undefined;

function makeFixture(): string {
  fixture ??= mkdtempSync(path.join(tmpdir(), "affected-run-fixture-"));
  return fixture;
}

function probe(name: string, failing = false): { file: string; report: string } {
  const dir = makeFixture();
  const report = path.join(dir, `${name}.home`);
  writeFileSync(
    path.join(dir, `${name}.test.ts`),
    `import { expect, test } from "bun:test"; import { writeFileSync } from "node:fs"; import { homedir } from "node:os"; test("${name}", () => { writeFileSync(${JSON.stringify(report)}, homedir()); expect(${failing ? "true" : "false"}).toBe(false); });`,
  );
  return { file: `${name}.test.ts`, report };
}

afterEach(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true });
  fixture = undefined;
});

describe("bug #1454: affected tests never share the runner's home", () => {
  test("parallel test files see separate homes in homedir() and each home is removed", async () => {
    const first = probe("first");
    const second = probe("second");
    const outcomes = await Promise.all([
      runAffectedTest(makeFixture(), first.file),
      runAffectedTest(makeFixture(), second.file),
    ]);
    expect(outcomes.map((outcome) => outcome.exitCode)).toEqual([0, 0]);
    const homes = [readFileSync(first.report, "utf8"), readFileSync(second.report, "utf8")];
    expect(homes).not.toContain(homedir());
    expect(new Set(homes).size).toBe(2);
    expect(homes.every((home) => !existsSync(home))).toBe(true);
  }, 60_000);

  test("a failing file reports a non-zero exit code with its test output", async () => {
    const failing = probe("failing", true);
    const outcome = await runAffectedTest(makeFixture(), failing.file);
    expect(outcome.file).toBe(failing.file);
    expect(outcome.exitCode).not.toBe(0);
    expect(outcome.output).toContain("(fail) failing");
    expect(existsSync(readFileSync(failing.report, "utf8"))).toBe(false);
  }, 60_000);
});
