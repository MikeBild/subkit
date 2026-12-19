import { expect, test } from "bun:test";
import { retestVerdict } from "./retest.ts";

const report = (outcome: string, cases: { id: string; status: string }[], extra = {}) => ({
  suite: "connector-oauth",
  outcome,
  reason: `suite ${outcome}`,
  cases,
  ...extra,
});

test("bug #1601: a retest whose suite ended blocked without a receipt is not passed", () => {
  const verdict = retestVerdict(
    [
      report("blocked", [
        { id: "cockpit-connect-selected-oauth-connector-from-consent", status: "inconclusive" },
      ]),
    ],
    "cockpit-connect-selected-oauth-connector-from-consent",
  );
  expect(verdict).toEqual({
    kind: "not-passed",
    statuses: ["inconclusive"],
    reasons: ["connector-oauth: blocked, suite blocked"],
  });
});

test("a retest passes only when every report of the requested journey passed without error", () => {
  const id = "requested";
  expect(retestVerdict([report("passed", [{ id, status: "passed" }])], id)).toEqual({
    kind: "passed",
  });
  expect(retestVerdict([report("passed", [{ id: "sibling", status: "passed" }])], id)).toEqual({
    kind: "missing",
  });
  for (const status of ["failed", "blocked", "inconclusive"])
    expect(retestVerdict([report("regression", [{ id, status }])], id).kind).toBe("not-passed");
  expect(
    retestVerdict([report("passed", [{ id, status: "passed" }], { error: "publish failed" })], id)
      .kind,
  ).toBe("not-passed");
  expect(
    retestVerdict(
      [
        report("passed", [{ id, status: "passed" }]),
        report("blocked", [{ id, status: "blocked" }]),
      ],
      id,
    ).kind,
  ).toBe("not-passed");
});
