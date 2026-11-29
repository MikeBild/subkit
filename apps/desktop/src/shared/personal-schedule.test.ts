import { describe, expect, test } from "bun:test";
import {
  desktopQuietHours,
  personalSchedule,
  scheduleWithQuietHours,
} from "./personal-schedule.ts";

describe("personal notification schedule in Desktop settings", () => {
  test("maps a working window to quiet hours and keeps selected weekdays across edits", () => {
    const original = {
      mode: "working_hours" as const,
      from: "08:00",
      to: "18:00",
      days: [1, 3, 5],
    };
    const schedule = personalSchedule({ notifications: original })!;
    expect(desktopQuietHours(schedule)).toEqual({ enabled: true, start: "18:00", end: "08:00" });
    expect(
      scheduleWithQuietHours(schedule, { enabled: true, start: "16:30", end: "08:00" }),
    ).toEqual({ ...original, to: "16:30" });
    expect(
      scheduleWithQuietHours(schedule, { enabled: false, start: "18:00", end: "08:00" }),
    ).toEqual({ mode: "immediately" });
  });

  test("an unset weekday list retains its server meaning and a new daily window spans the week", () => {
    const hours = { enabled: true, start: "22:00", end: "07:00" };
    const window = { mode: "working_hours", from: "07:00", to: "22:00" } as const;
    expect(scheduleWithQuietHours(window, hours)).toEqual(window);
    expect(scheduleWithQuietHours({ mode: "immediately" }, hours)).toEqual({
      ...window,
      days: [1, 2, 3, 4, 5, 6, 7],
    });
    const digest = personalSchedule({ notifications: { mode: "daily_digest", at: "08:15" } })!;
    expect(digest).toEqual({ mode: "daily_digest", at: "08:15" });
    expect(desktopQuietHours(digest).enabled).toBe(false);
  });

  test("ignores incomplete or invalid server responses", () => {
    for (const notifications of [
      null,
      {},
      { mode: "working_hours", from: "24:00", to: "07:00" },
      { mode: "daily_digest", at: "later" },
      { mode: "working_hours", from: "09:00", to: "18:00", days: [8] },
    ]) {
      expect(personalSchedule({ notifications })).toBeNull();
    }
  });
});
