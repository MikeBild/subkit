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
