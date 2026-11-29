import { parseClock } from "@shared/quiet-hours.ts";
import { DEFAULT_QUIET_HOURS, type QuietHours } from "./quiet-hours.ts";

export type PersonalSchedule =
  | { mode: "immediately" }
  | { mode: "working_hours"; from: string; to: string; days?: number[] }
  | { mode: "daily_digest"; at: string };

export function personalSchedule(body: unknown): PersonalSchedule | null {
  if (!body || typeof body !== "object" || !("notifications" in body)) return null;
  const schedule = body.notifications;
  if (!schedule || typeof schedule !== "object" || !("mode" in schedule)) return null;
  if (schedule.mode === "immediately") return { mode: "immediately" };
  if (
    schedule.mode === "daily_digest" &&
    "at" in schedule &&
    typeof schedule.at === "string" &&
    parseClock(schedule.at) !== null
  )
    return { mode: "daily_digest", at: schedule.at };
  if (schedule.mode !== "working_hours" || !("from" in schedule) || !("to" in schedule))
    return null;
  const { from, to } = schedule;
  if (
    typeof from !== "string" ||
    typeof to !== "string" ||
    parseClock(from) === null ||
    parseClock(to) === null
  )
    return null;
  const days = "days" in schedule ? schedule.days : undefined;
  if (
    days !== undefined &&
    (!Array.isArray(days) ||
      !days.length ||
      !days.every((day) => Number.isInteger(day) && day >= 1 && day <= 7))
  )
    return null;
  return { mode: "working_hours", from, to, ...(days ? { days } : {}) };
}

export function desktopQuietHours(schedule: PersonalSchedule): QuietHours {
  return schedule.mode === "working_hours"
    ? { enabled: true, start: schedule.to, end: schedule.from }
    : { ...DEFAULT_QUIET_HOURS };
}

export function scheduleWithQuietHours(
  current: PersonalSchedule,
  hours: QuietHours,
): PersonalSchedule {
  if (!hours.enabled || hours.start === hours.end) return { mode: "immediately" };
  const days = current.mode === "working_hours" ? current.days : [1, 2, 3, 4, 5, 6, 7];
  return { mode: "working_hours", from: hours.end, to: hours.start, ...(days ? { days } : {}) };
}
