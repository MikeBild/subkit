import { describe, expect, test } from "bun:test";
import { retryAfterHeaderMs as retryAfterMs } from "@shared/backoff.ts";
import { FROZEN_NOW } from "../../test-helpers/determinism/clock.ts";
import {
  CIRCUIT_PAUSE_CAP_MS,
  type CircuitRow,
  circuitAfterFailure,
  circuitPauseBlocks,
  circuitPauseMs,
} from "./circuit-policy.ts";

const BASE = 60_000;
const T0 = FROZEN_NOW;

const closed: CircuitRow = {
  circuit_state: "closed",
  circuit_failure_count: 0,
  circuit_threshold: 5,
  circuit_reset_ms: BASE,
  circuit_open_until: null,
  circuit_pause_ms: null,
};

function rateLimited(started_at_ms: number, now_ms: number, retry_after_ms: number | null = null) {
  return { started_at_ms, now_ms, rate_limited: true, retry_after_ms };
}

describe("the pause a rate limit opens", () => {
  test("is the provider's Retry-After when it is longer than the base", () => {
    const decision = circuitAfterFailure(closed, rateLimited(T0, T0, 120_000));
    expect(decision.opens).toBe(true);
    expect(decision.pause_ms).toBe(120_000);
    expect(decision.set.circuit_state).toBe("open");
    expect(decision.set.circuit_open_until?.getTime()).toBe(T0 + 120_000);
  });

  test("is the base when Retry-After is shorter, absent, or an HTTP date in the past", () => {
    expect(circuitAfterFailure(closed, rateLimited(T0, T0, 5_000)).pause_ms).toBe(BASE);
    expect(circuitAfterFailure(closed, rateLimited(T0, T0, null)).pause_ms).toBe(BASE);
    const past = new Date(T0 - 3_600_000).toUTCString();
    expect(circuitAfterFailure(closed, rateLimited(T0, T0, retryAfterMs(past, T0))).pause_ms).toBe(
      BASE,
    );
  });

  test("reads Retry-After as seconds and as an HTTP date", () => {
    expect(retryAfterMs("90", T0)).toBe(90_000);
    expect(retryAfterMs(new Date(T0 + 300_000).toUTCString(), T0)).toBe(300_000);
  });

  test("is capped at 30 minutes", () => {
    expect(circuitAfterFailure(closed, rateLimited(T0, T0, 7_200_000)).pause_ms).toBe(
      CIRCUIT_PAUSE_CAP_MS,
    );
  });

  test("opens at once, while other failures still wait for the threshold", () => {
    const unavailable = {
      started_at_ms: T0,
      now_ms: T0,
      rate_limited: false,
      retry_after_ms: null,
    };
    expect(circuitAfterFailure(closed, unavailable).opens).toBe(false);
    expect(circuitAfterFailure({ ...closed, circuit_failure_count: 4 }, unavailable).opens).toBe(
      true,
    );
  });
});

describe("growing the pause", () => {
  const open: CircuitRow = {
    ...closed,
    circuit_state: "open",
    circuit_failure_count: 1,
    circuit_open_until: new Date(T0 + BASE),
    circuit_pause_ms: BASE,
  };

  test("a previous duration is used only when a new pause grows", () => {
    expect(
      circuitPauseMs({ base_ms: BASE, grows: false, previous_ms: 3 * BASE, retry_after_ms: null }),
    ).toBe(BASE);
    expect(
      circuitPauseMs({ base_ms: BASE, grows: true, previous_ms: null, retry_after_ms: null }),
    ).toBe(BASE);
  });

  test("rows with only one stored pause field start again at the base duration", () => {
    for (const row of [
      { ...open, circuit_open_until: null },
      { ...open, circuit_pause_ms: null },
    ]) {
      const decision = circuitAfterFailure(row, rateLimited(T0 + BASE, T0 + BASE));
      expect(decision).toMatchObject({ opens: true, grows: false, pause_ms: BASE });
    }
  });

  test("a request in flight when the pause began neither re-opens nor grows it", () => {
    const decision = circuitAfterFailure(open, rateLimited(T0 - 1_000, T0 + 500));
    expect(decision.opens).toBe(false);
    expect(decision.grows).toBe(false);
    expect(decision.set).toEqual({ circuit_failure_count: 2 });
  });

  test("a request started while the pause was on never grows it", () => {
    expect(circuitAfterFailure(open, rateLimited(T0 + 10_000, T0 + 20_000)).opens).toBe(false);
  });

  test("a request started after the pause ended doubles it", () => {
    const halfOpen = { ...open, circuit_state: "half-open" };
    const decision = circuitAfterFailure(halfOpen, rateLimited(T0 + BASE, T0 + BASE + 100));
    expect(decision.opens).toBe(true);
    expect(decision.grows).toBe(true);
    expect(decision.pause_ms).toBe(2 * BASE);
    expect(decision.set.circuit_open_until?.getTime()).toBe(T0 + BASE + 100 + 2 * BASE);
  });

  test("doubling still yields to a longer Retry-After and to the cap", () => {
    const after = T0 + BASE;
    expect(circuitAfterFailure(open, rateLimited(after, after, 600_000)).pause_ms).toBe(600_000);
    const long = { ...open, circuit_pause_ms: 20 * 60_000 };
    expect(circuitAfterFailure(long, rateLimited(after, after)).pause_ms).toBe(
      CIRCUIT_PAUSE_CAP_MS,
    );
  });

  test("three refusals in a row after the pause ended grow it once", () => {
    const after = T0 + BASE;
    let row: CircuitRow = open;
    const pauses: number[] = [];
    for (let i = 0; i < 3; i++) {
      const decision = circuitAfterFailure(row, rateLimited(after, after + i));
      if (decision.pause_ms !== null) pauses.push(decision.pause_ms);
      row = { ...row, ...decision.set };
    }
    expect(pauses).toEqual([2 * BASE]);
    expect(row.circuit_pause_ms).toBe(2 * BASE);
  });
});

describe("whether the pause blocks calls", () => {
  test("reads the reset interval for older rows without a stored pause end", () => {
    const row = { ...closed, circuit_state: "open", circuit_opened_at: new Date(T0) };
    expect(circuitPauseBlocks(row, T0 + BASE - 1)).toBe(true);
    expect(circuitPauseBlocks(row, T0 + BASE)).toBe(false);
    expect(circuitPauseBlocks({ ...row, circuit_opened_at: null }, T0)).toBe(false);
    expect(circuitPauseBlocks({ ...row, circuit_state: "closed" }, T0)).toBe(false);
  });

  test("blocks until the stored end and not after", () => {
    const row = {
      circuit_state: "open",
      circuit_open_until: new Date(T0 + 120_000),
      circuit_reset_ms: BASE,
      circuit_opened_at: new Date(T0),
    };
    expect(circuitPauseBlocks(row, T0 + BASE)).toBe(true);
    expect(circuitPauseBlocks(row, T0 + 120_000)).toBe(false);
  });
});
