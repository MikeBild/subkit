import { expect, test } from "bun:test";
import { budgetReceipt, marquesasWindow } from "../http-budget/decisions.mjs";

test("AC-1: the date-difference window includes midnight but excludes 09:30 UTC", () => {
  expect(marquesasWindow(new Date("2026-12-31T00:00:00Z")).status).toBe("ready");
  expect(marquesasWindow(new Date("2026-12-31T09:29:59Z")).status).toBe("ready");
  expect(marquesasWindow(new Date("2026-12-31T09:30:00Z"))).toEqual({
    status: "blocked",
    nextWindow: "2027-01-01T00:00:00.000Z",
  });
});
test("AC-5: missing observations and failed log correlation cannot produce a pass", () => {
  expect(budgetReceipt(["one"], null).cases[0]?.status).toBe("inconclusive");
  expect(
    budgetReceipt(["one"], { journeys: [{ id: "one", status: "passed" }], missing: ["trace"] })
      .cases[0]?.status,
  ).toBe("inconclusive");
  expect(
    budgetReceipt(["one"], {
      journeys: [{ id: "one", status: "passed", actual: { used: 1 } }],
      missing: [],
    }).cases[0]?.status,
  ).toBe("passed");
});
test("AC-2: observed product failures retain expected and actual readbacks", () => {
  expect(
    budgetReceipt(["one"], {
      journeys: [{ id: "one", status: "failed", expected: "refund", actual: { used: 1 } }],
      missing: [],
    }).cases[0],
  ).toMatchObject({ status: "failed", expected: "refund", actual: { used: 1 } });
});

test("AC-4: Retry-After matches the reset and refuses a missing or invalid header", async () => {
  const { retryAfterMatches } = await import("../http-budget/decisions.mjs");
  const now = Date.parse("2026-12-12T10:00:00Z");
  expect(retryAfterMatches("3600", "2026-12-12T11:00:00Z", now, now + 1000)).toBe(true);
  for (const header of [null, "", "0", "-1", "NaN", "1.5", "7200"])
    expect(retryAfterMatches(header, "2026-12-12T11:00:00Z", now, now + 1000)).toBe(false);
});

test("AC-5: preflight replaces stale passes and blocks missing Chromium", async () => {
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(`${tmpdir()}/budget-preflight-`);
  try {
    writeFileSync(
      `${dir}/spec-results.json`,
      JSON.stringify({ cases: [{ id: "one", status: "passed" }] }),
    );
    writeFileSync(`${dir}/result.json`, "stale");
    const child = Bun.spawn(["node", "qa/http-budget/journey.mjs", "--preflight"], {
      env: {
        ...process.env,
        QA_OPERATOR_OUTPUT: dir,
        QA_BUDGET_CASE: "utf8-input",
        QA_BUDGET_IDS: '["one"]',
        QA_CHROMIUM_EXECUTABLE: `${dir}/missing-browser`,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await child.exited).toBe(77);
    expect(JSON.parse(readFileSync(`${dir}/spec-results.json`, "utf8")).cases[0]).toMatchObject({
      status: "blocked",
      reason: expect.stringContaining("missing-browser"),
    });
    expect(await Bun.file(`${dir}/result.json`).exists()).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("AC-3/4: each request must have its own budget, history and provider delta", async () => {
  const decisions = await import("../http-budget/decisions.mjs");
  expect(decisions.requestEffectsMatch).toBeFunction();
  const before = { usage: 1, receiver: 1, history: [{ id: "old", status: "succeeded" }] };
  const after = {
    usage: 2,
    receiver: 2,
    history: [...before.history, { id: "new", status: "succeeded" }],
  };
  expect(decisions.requestEffectsMatch(before, after, "new")).toBe(true);
  expect(decisions.requestEffectsMatch(before, { ...after, receiver: 3 }, "new")).toBe(false);
  expect(decisions.requestEffectsMatch(before, { ...after, receiver: 1 }, "new")).toBe(false);
  expect(decisions.requestEffectsMatch(before, before, null)).toBe(true);
  expect(decisions.requestEffectsMatch(before, { ...before, history: after.history }, null)).toBe(
    false,
  );
  expect(decisions.requestEffectsMatch(before, { ...before, usage: 0 }, null)).toBe(false);
  expect(decisions.requestEffectsMatch(before, { ...before, receiver: 2 }, null)).toBe(false);
});
