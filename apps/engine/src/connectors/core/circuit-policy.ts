export const CIRCUIT_PAUSE_CAP_MS = 30 * 60 * 1000;

export interface CircuitRow {
  readonly circuit_state: string;
  readonly circuit_failure_count: number;
  readonly circuit_threshold: number;
  readonly circuit_reset_ms: number;
  readonly circuit_open_until: Date | null;
  readonly circuit_pause_ms: number | null;
}

export interface CircuitFailure {
  readonly started_at_ms: number;
  readonly now_ms: number;
  readonly rate_limited: boolean;
  readonly retry_after_ms: number | null;
}

export interface CircuitFailureDecision {
  readonly opens: boolean;
  readonly grows: boolean;
  readonly pause_ms: number | null;
  readonly set: {
    readonly circuit_failure_count: number;
    readonly circuit_state?: "open";
    readonly circuit_opened_at?: Date;
    readonly circuit_open_until?: Date;
    readonly circuit_pause_ms?: number;
    readonly circuit_probe_until?: null;
  };
}

export function circuitPauseMs(input: {
  readonly base_ms: number;
  readonly previous_ms: number | null;
  readonly grows: boolean;
  readonly retry_after_ms: number | null;
}): number {
  const floor = input.grows && input.previous_ms !== null ? input.previous_ms * 2 : input.base_ms;
  return Math.min(Math.max(floor, input.retry_after_ms ?? 0), CIRCUIT_PAUSE_CAP_MS);
}

export function circuitAfterFailure(
  row: CircuitRow,
  failure: CircuitFailure,
): CircuitFailureDecision {
  const count = row.circuit_failure_count + 1;
  const until = row.circuit_open_until?.getTime() ?? null;
  const pauseEnded = until !== null && failure.started_at_ms >= until;
  const outsidePause = until === null || pauseEnded;
  const opens = outsidePause && (failure.rate_limited || count >= row.circuit_threshold);
  if (!opens)
    return { opens: false, grows: false, pause_ms: null, set: { circuit_failure_count: count } };
  const grows = pauseEnded && row.circuit_pause_ms !== null;
  const pause_ms = circuitPauseMs({
    base_ms: row.circuit_reset_ms,
    previous_ms: row.circuit_pause_ms,
    grows,
    retry_after_ms: failure.retry_after_ms,
  });
  return {
    opens: true,
    grows,
    pause_ms,
    set: {
      circuit_failure_count: count,
      circuit_state: "open",
      circuit_opened_at: new Date(failure.now_ms),
      circuit_open_until: new Date(failure.now_ms + pause_ms),
      circuit_pause_ms: pause_ms,
      circuit_probe_until: null,
    },
  };
}

export function circuitPauseBlocks(
  row: Pick<CircuitRow, "circuit_state" | "circuit_open_until" | "circuit_reset_ms"> & {
    readonly circuit_opened_at: Date | null;
  },
  now_ms: number,
): boolean {
  if (row.circuit_state !== "open") return false;
  if (row.circuit_open_until !== null) return now_ms < row.circuit_open_until.getTime();
  if (row.circuit_opened_at === null) return false;
  return now_ms - row.circuit_opened_at.getTime() < row.circuit_reset_ms;
}
