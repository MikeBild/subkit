import { expect, test } from "bun:test";
import { translate } from "@/lib/i18n";
import { lateRunSentence } from "./late-run";

const run = (occurrence: {
  state: "ran" | "ran_late";
  reason_code: string | null;
  skipped_count: number;
}) => ({
  schedule_occurrence: { ...occurrence, planned_at: "2026-12-01T07:00:00.000Z" },
  started_at: "2026-12-01T10:02:00.000Z",
  created_at: "2026-12-01T10:02:00.000Z",
});
const sentence = (input: Parameters<typeof lateRunSentence>[0], locale: "de" | "en") =>
  lateRunSentence(input, (key, values) => translate(locale, key, values), locale);

test("a run merged after the computer slept says how late, why and what it stands for", () => {
  const late = run({ state: "ran_late", reason_code: "computer_asleep", skipped_count: 2 });
  expect(sentence(late, "en")).toBe(
    "Ran 3 hours later than planned because the computer was asleep. 2 earlier planned runs were merged into this one.",
  );
  expect(sentence(late, "de")).toBe(
    [
      translate("de", "runs.late.asleep", { late: "3 Stunden" }),
      translate("de", "runs.late.merged.other", { count: 2 }),
    ].join(" "),
  );
});

test("a late start without a known sleep names no cause", () => {
  const late = run({ state: "ran_late", reason_code: "late_start", skipped_count: 0 });
  expect(sentence(late, "en")).toBe("Ran 3 hours later than planned.");
});

test("a run on time and a run without a schedule say nothing", () => {
  expect(sentence(run({ state: "ran", reason_code: null, skipped_count: 0 }), "en")).toBeNull();
  expect(
    sentence(
      { ...run({ state: "ran", reason_code: null, skipped_count: 0 }), schedule_occurrence: null },
      "en",
    ),
  ).toBeNull();
});
