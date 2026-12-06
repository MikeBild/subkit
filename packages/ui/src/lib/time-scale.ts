import type { StatusState } from "./status-vocabulary";

export interface TimeSpan {
  id: string;
  lane: string;
  label: string;
  start: string;
  end: string;
  status?: StatusState | undefined;
}

export interface TimeMark {
  id: string;
  at: string;
  label: string;
  status?: StatusState | undefined;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const STEPS = [
  MINUTE,
  5 * MINUTE,
  15 * MINUTE,
  30 * MINUTE,
  HOUR,
  3 * HOUR,
  6 * HOUR,
  12 * HOUR,
  DAY,
  2 * DAY,
  7 * DAY,
  14 * DAY,
  30 * DAY,
  91 * DAY,
  365 * DAY,
] as const;

export interface TimeDomain {
  from: number;
  to: number;
}

export function timeDomain(times: readonly number[]): TimeDomain | null {
  const finite = times.filter(Number.isFinite);
  if (finite.length === 0) return null;
  const from = Math.min(...finite);
  const to = Math.max(...finite);
  if (from === to) return { from: from - HOUR / 2, to: to + HOUR / 2 };
  const pad = (to - from) * 0.02;
  return { from: from - pad, to: to + pad };
}

export const timePercent = (time: number, domain: TimeDomain): number =>
  Math.min(100, Math.max(0, ((time - domain.from) / (domain.to - domain.from)) * 100));

export function timeStep(domain: TimeDomain, maxTicks: number): number {
  const span = domain.to - domain.from;
  return STEPS.find((step) => Math.floor(span / step) + 1 <= Math.max(2, maxTicks)) ?? 365 * DAY;
}

export function timeTicks(domain: TimeDomain, maxTicks: number): number[] {
  const step = timeStep(domain, maxTicks);
  const first = Math.ceil(domain.from / step) * step;
  const ticks: number[] = [];
  for (let time = first; time <= domain.to && ticks.length < 60; time += step) ticks.push(time);
  return ticks;
}

export function timeTickFormat(step: number, locale: string): (time: number) => string {
  const options: Intl.DateTimeFormatOptions =
    step < DAY
      ? { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }
      : step < 30 * DAY
        ? { day: "numeric", month: "short", timeZone: "UTC" }
        : { month: "short", year: "numeric", timeZone: "UTC" };
  const format = new Intl.DateTimeFormat(locale, options);
  return (time) => format.format(new Date(time));
}
