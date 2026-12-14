import { expect, test } from "bun:test";
import { translate } from "@/lib/i18n";
import {
  environmentLabelKey,
  fullTimestamp,
  runStartedText,
  runStepRole,
  stepEnd,
  stepsOpenByDefault,
  stepsSummary,
} from "./run-result-view";

const done = { status: "succeeded" };

test("the step summary says how many steps ran and whether all are done", () => {
  const all = stepsSummary([done, done, done]);
  expect(all && translate("de", all.key, all.values)).toBe("3 Schritte · alle fertig");
  expect(all && translate("en", all.key, all.values)).toBe("3 steps · all done");
  const one = stepsSummary([done]);
  expect(one && translate("de", one.key, one.values)).toBe("1 Schritt · fertig");
  const failed = stepsSummary([{ status: "failed" }, { status: "skipped" }]);
  expect(failed && translate("de", failed.key, failed.values)).toBe(
    "1 von 2 Schritten fehlgeschlagen",
  );
  const running = stepsSummary([done, { status: "running" }]);
  expect(running && translate("en", running.key, running.values)).toBe("1 of 2 steps done");
  expect(stepsSummary([])).toBeNull();
});

test("the step list opens by itself only when something needs a look", () => {
  expect(stepsOpenByDefault([done, done])).toBe(false);
  expect(stepsOpenByDefault([done, { status: "failed" }])).toBe(true);
  expect(stepsOpenByDefault([{ status: "succeeded", held: true }])).toBe(true);
  expect(stepsOpenByDefault([{ status: "running" }])).toBe(true);
});

test("a step ends with its duration, or with a word when it did not finish normally", () => {
  expect(stepEnd({ status: "succeeded", duration_ms: 128 })).toEqual({ kind: "duration", ms: 128 });
  expect(stepEnd({ status: "failed", duration_ms: 12 })).toEqual({
    kind: "word",
    key: "runs.flow.failedStep",
    tone: "error",
  });
  expect(stepEnd({ status: "skipped", duration_ms: null })).toMatchObject({
    key: "runs.flow.skipped",
  });
  expect(stepEnd({ status: "succeeded", held: true, duration_ms: 3 })).toMatchObject({
    key: "runs.flow.held",
  });
});

test("the step role prefers what the run recorded over the definition", () => {
  expect(runStepRole("read", "write", false)).toBe("write");
  expect(runStepRole("read", null, false)).toBe("read");
  expect(runStepRole(null, null, false)).toBe("compute");
  expect(runStepRole("compute", null, true)).toBe("agent");
});

test("the full timestamp names the weekday and the time zone of the display zone", () => {
  const text = fullTimestamp("de", "2026-12-07T10:36:02Z", "Europe/Berlin");
  expect(text).toContain("Montag");
  expect(text).toContain("11:36:02");
  expect(text).toContain("Mitteleurop\u00e4ische");
  expect(fullTimestamp("en", "not a date", "UTC")).toBe("not a date");
});

test("the start time reads as date and minute in the display zone", () => {
  expect(runStartedText("de", "2026-12-07T10:36:02.000Z", "Europe/Berlin")).toBe(
    "07.12.2026, 11:36",
  );
  expect(runStartedText("en", "2026-12-07T10:36:02.000Z", "America/New_York")).toMatch(
    /^Dec 7, 2026(,| at) 5:36\sAM$/,
  );
  expect(runStartedText("de", "kaputt", "UTC")).toBe("kaputt");
});

test("the environment of a run maps to its label", () => {
  expect(environmentLabelKey("prod")).toBe("authority.production");
  expect(environmentLabelKey("dev")).toBe("authority.development");
  expect(environmentLabelKey(undefined)).toBeNull();
  expect(environmentLabelKey("staging")).toBeNull();
});

test("the step summary counts unreached planned steps and steps skipped behind a held write", () => {
  const done = { status: "succeeded" };
  const behindHeld = { status: "skipped", error: { code: "skipped_dependency_held" } };
  const branchSkip = { status: "skipped" };
  expect(stepsSummary([done, done, { ...done, held: true }, behindHeld], 6)).toEqual({
    key: "runs.flow.progress",
    values: { done: 2, count: 6 },
  });
  expect(stepsSummary([done, branchSkip])).toEqual({
    key: "runs.flow.allDone.other",
    values: { count: 2 },
  });
  expect(stepsSummary([done, done], 1)?.values.count).toBe(2);
});
