import { expect, test } from "bun:test";
import {
  countOutcomes,
  runOutcomeOf,
  runWasHeld,
  runWasTrial,
  successRate,
  summarizeRuns,
} from "./run-history";

test("a real run counts as success or failure", () => {
  expect(runOutcomeOf({ status: "succeeded" })).toBe("success");
  expect(runOutcomeOf({ status: "failed" })).toBe("fail");
  expect(runOutcomeOf({ status: "timed_out" })).toBe("fail");
  expect(runOutcomeOf({ status: "running" })).toBeNull();
});

test("held effects and trial runs count as held, never as success", () => {
  expect(runOutcomeOf({ status: "succeeded", held_effects: true })).toBe("held");
  expect(runOutcomeOf({ status: "succeeded", outcome: { kind: "held" } })).toBe("held");
  expect(runOutcomeOf({ status: "succeeded", hold_writes: true })).toBe("held");
  expect(runWasTrial({ hold_writes: true })).toBe(true);
  expect(runWasHeld({ status: "succeeded", hold_writes: true })).toBe(false);
});

test("two green trial runs give no success rate instead of 100 %", () => {
  const outcomes = [
    runOutcomeOf({ status: "succeeded", hold_writes: true }),
    runOutcomeOf({ status: "succeeded", hold_writes: true }),
  ].filter((entry) => entry !== null);
  const counts = countOutcomes(outcomes);
  expect(counts).toEqual({ success: 0, fail: 0, held: 2 });
  expect(successRate(counts)).toBeNull();
  expect(summarizeRuns(outcomes).rate).toBeNull();
});
