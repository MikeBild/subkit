export interface BackgroundWork {
  deferred(): boolean;
  sleptAt(instant: Date): boolean;
}

export interface SleepPeriod {
  from: Date;
  until: Date;
}

export interface PowerState extends BackgroundWork {
  defer(value: boolean): void;
  sleepsSince(from: Date): void;
  slept(period: SleepPeriod): void;
}

export const SLEEP_PERIOD_LIMIT = 50;

export const ALWAYS_RUNNING: BackgroundWork = { deferred: () => false, sleptAt: () => false };

export function createPowerState(): PowerState {
  let deferred = false;
  let asleepSince: Date | null = null;
  let periods: SleepPeriod[] = [];
  return {
    deferred: () => deferred,
    defer(value) {
      deferred = value;
    },
    sleepsSince(from) {
      const lastWake = periods.at(-1)?.until;
      if (!lastWake || from.getTime() > lastWake.getTime()) asleepSince = from;
    },
    slept(period) {
      asleepSince = null;
      if (period.until.getTime() <= period.from.getTime()) return;
      periods = [...periods, period].slice(-SLEEP_PERIOD_LIMIT);
    },
    sleptAt(instant) {
      const at = instant.getTime();
      if (asleepSince && at >= asleepSince.getTime()) return true;
      return periods.some(({ from, until }) => at >= from.getTime() && at <= until.getTime());
    },
  };
}
