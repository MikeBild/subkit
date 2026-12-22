import { expect, test } from "bun:test";
import { latenessText } from "./schedule-lateness.ts";

const planned = "2026-12-01T07:00:00.000Z";

test.each([
  ["2026-12-01T07:06:00.000Z", "6 Minuten", "6 minutes"],
  ["2026-12-01T08:00:00.000Z", "1 Stunde", "1 hour"],
  ["2026-12-01T10:05:00.000Z", "3 Stunden", "3 hours"],
  ["2026-12-04T07:00:00.000Z", "3 Tage", "3 days"],
])("a start at %s is told in the largest fitting unit", (started, de, en) => {
  expect(latenessText(planned, started, "de")).toBe(de);
  expect(latenessText(planned, started, "en")).toBe(en);
});
