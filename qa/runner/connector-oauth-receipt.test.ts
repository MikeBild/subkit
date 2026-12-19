import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const TAG = "v14.18.1";

const receipt = (result: unknown) => {
  const dir = mkdtempSync(join(tmpdir(), "connector-oauth-receipt-"));
  try {
    writeFileSync(join(dir, "release.json"), JSON.stringify({ tag: TAG }));
    writeFileSync(join(dir, "result.json"), JSON.stringify(result));
    const run = spawnSync(
      "python3",
      [join(ROOT, "qa/cloud/first_party.py"), "connector-oauth", dir, TAG],
      { encoding: "utf8", cwd: ROOT },
    );
    return {
      status: run.status,
      stderr: run.stderr,
      cases: run.status === 0 ? (JSON.parse(run.stdout).cases as Record<string, unknown>[]) : [],
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const passedCase = (decision: "Allow" | "Deny") => ({
  decision,
  expected: `${decision} outcome`,
  cockpit_verdict: "passed",
  subscription_verdict: "passed",
});

test("bug #1601: a connector OAuth receipt that stopped during Allow is inconclusive and carries the journey blocker", () => {
  const blocker = "locator.click: Timeout 30000ms exceeded waiting for Allow";
  const result = receipt({
    release: TAG,
    cases: [{ decision: "Allow", expected: "Allow outcome" }],
    blocker,
  });
  expect(result.stderr).not.toContain("ValueError");
  expect(result.status).toBe(0);
  expect(result.cases.map((row) => [row.id, row.status])).toEqual([
    ["cockpit-connect-selected-oauth-connector-from-consent", "inconclusive"],
    ["cockpit-decline-selected-oauth-connector-signin", "inconclusive"],
    ["subscription-deliver-finished-connector-signin-outcome", "inconclusive"],
  ]);
  for (const row of result.cases) expect(String(row.actual)).toContain(blocker);
});

test("bug #1601: a connector OAuth receipt without any case is inconclusive and names the missing decisions", () => {
  const result = receipt({ release: TAG, cases: [] });
  expect(result.status).toBe(0);
  expect(result.cases.every((row) => row.status === "inconclusive")).toBe(true);
  expect(String(result.cases[0]?.actual)).toContain("Allow");
});

test("a complete connector OAuth receipt keeps its verdicts", () => {
  const result = receipt({
    release: TAG,
    cases: [passedCase("Allow"), passedCase("Deny")],
    subscription: { active: true, event_pattern: "connector.oauth.signin_finished" },
    control: { received: true, status: "succeeded" },
  });
  expect(result.status).toBe(0);
  expect(result.cases.map((row) => row.status)).toEqual(["passed", "passed", "passed"]);
  expect(result.cases.some((row) => "actual" in row)).toBe(false);
});

test("malformed connector OAuth receipts keep failing", () => {
  for (const malformed of [
    [],
    { release: TAG },
    { release: TAG, cases: [passedCase("Allow"), passedCase("Allow")] },
    { release: TAG, cases: [passedCase("Allow"), { decision: "Maybe" }] },
    { release: TAG, cases: [passedCase("Allow"), "Deny"] },
  ]) {
    const result = receipt(malformed);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("ValueError");
  }
});
