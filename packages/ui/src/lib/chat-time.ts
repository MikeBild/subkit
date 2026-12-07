export type ChatTimeSide = "answer" | "subkit" | "system";

export interface ChatTimeEntry {
  at: string;
  side: ChatTimeSide;
}

export interface ChatTimeMark {
  day: boolean;
  time: boolean;
}

export type ChatDayKind = "today" | "yesterday" | "date";

export const CHAT_TIME_WINDOW_MINUTES = 5;

const formats = new Map<string, Intl.DateTimeFormat>();

function formatter(
  tag: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${tag}|${timeZone}|${JSON.stringify(options)}`;
  const cached = formats.get(key);
  if (cached) return cached;
  const created = new Intl.DateTimeFormat(tag, { ...options, timeZone });
  formats.set(key, created);
  return created;
}

export function validTimeZone(zone: string | null | undefined): zone is string {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function instant(iso: string): number | null {
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : at;
}

export function chatDayKey(iso: string, timeZone: string): string {
  const at = instant(iso);
  if (at === null) return "";
  const parts = formatter("en-CA", timeZone, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function previousDayKey(key: string): string {
  const [year = 0, month = 1, day = 1] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
}

export function chatDayKind(iso: string, now: number, timeZone: string): ChatDayKind {
  const day = chatDayKey(iso, timeZone);
  const today = chatDayKey(new Date(now).toISOString(), timeZone);
  if (day === today) return "today";
  if (day === previousDayKey(today)) return "yesterday";
  return "date";
}

function hour(tag: string): "numeric" | "2-digit" {
  return tag.toLowerCase().startsWith("en") ? "numeric" : "2-digit";
}

export function chatClock(iso: string, tag: string, timeZone: string): string {
  const at = instant(iso);
  if (at === null) return "";
  return formatter(tag, timeZone, { hour: hour(tag), minute: "2-digit" }).format(at);
}

export function chatDate(iso: string, tag: string, timeZone: string): string {
  const at = instant(iso);
  if (at === null) return "";
  const parts = formatter(tag, timeZone, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(at);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const date = parts
    .filter((part) => part.type !== "weekday")
    .map((part) => part.value)
    .join("")
    .replace(/^[\s,]+/, "");
  return weekday ? `${weekday}, ${date}` : date;
}

export function chatStamp(iso: string, tag: string, timeZone: string): string {
  const at = instant(iso);
  if (at === null) return "";
  return formatter(tag, timeZone, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: hour(tag),
    minute: "2-digit",
    timeZoneName: "short",
  }).format(at);
}

export function chatTimeMarks(
  entries: readonly ChatTimeEntry[],
  timeZone: string,
  windowMinutes = CHAT_TIME_WINDOW_MINUTES,
): ChatTimeMark[] {
  let previous: { day: string; side: ChatTimeSide } | null = null;
  let shownAt: number | null = null;
  return entries.map((entry) => {
    const at = instant(entry.at);
    const day = chatDayKey(entry.at, timeZone);
    const newDay = at !== null && (previous === null || previous.day !== day);
    const time =
      at !== null &&
      (newDay ||
        previous === null ||
        previous.side !== entry.side ||
        shownAt === null ||
        at - shownAt > windowMinutes * 60_000);
    if (time) shownAt = at;
    if (at !== null) previous = { day, side: entry.side };
    return { day: newDay, time };
  });
}
