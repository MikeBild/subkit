const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function latenessText(planned_at: string, started_at: string, locale: "de" | "en"): string {
  const late = Math.max(MINUTE_MS, Date.parse(started_at) - Date.parse(planned_at));
  const [unit, size] =
    late >= 2 * DAY_MS
      ? (["day", DAY_MS] as const)
      : late >= HOUR_MS
        ? (["hour", HOUR_MS] as const)
        : (["minute", MINUTE_MS] as const);
  return new Intl.NumberFormat(locale === "de" ? "de-DE" : "en-US", {
    style: "unit",
    unit,
    unitDisplay: "long",
    maximumFractionDigits: 0,
  }).format(Math.round(late / size));
}
