import { describe, expect, test } from "bun:test";
import { assertNever } from "./assert-never.ts";
import {
  dataOf,
  idle,
  isSettled,
  LOAD_STATUSES,
  type LoadState,
  loadError,
  loaded,
  loading,
  mapLoadState,
  matchLoadState,
} from "./load-state.ts";

const states: LoadState<number, string>[] = [
  idle(),
  loading(),
  loading(1),
  loadError("down"),
  loadError("down", 1),
  loaded(2),
];

describe("LoadState", () => {
  test("constructors build one variant each and omit an absent previous value", () => {
    expect(idle()).toEqual({ status: "idle" });
    expect(loading()).toEqual({ status: "loading" });
    expect("previous" in loading()).toBe(false);
    expect(loading(3)).toEqual({ status: "loading", previous: 3 });
    expect(loadError("x")).toEqual({ status: "error", error: "x" });
    expect(loadError("x", 3)).toEqual({ status: "error", error: "x", previous: 3 });
    expect(loaded(3)).toEqual({ status: "success", data: 3 });
  });

  test("LOAD_STATUSES lists every status once", () => {
    expect(new Set(states.map((s) => s.status))).toEqual(new Set(LOAD_STATUSES));
  });

  test("isSettled is true only for success and error", () => {
    expect(states.map(isSettled)).toEqual([false, false, false, true, true, true]);
  });

  test("dataOf returns the current or previous data", () => {
    expect(states.map(dataOf)).toEqual([undefined, undefined, 1, undefined, 1, 2]);
  });

  test("mapLoadState maps data and previous data but keeps the status", () => {
    const mapped = states.map((s) => mapLoadState(s, (n) => n * 10));
    expect(mapped.map((s) => s.status)).toEqual(states.map((s) => s.status));
    expect(mapped.map(dataOf)).toEqual([undefined, undefined, 10, undefined, 10, 20]);
    expect(mapLoadState(loadError("down"), (n: number) => n)).toEqual(loadError("down"));
  });

  test("matchLoadState calls exactly the matching handler", () => {
    const label = (s: LoadState<number, string>) =>
      matchLoadState(s, {
        idle: () => "idle",
        loading: (prev) => `loading:${prev ?? "-"}`,
        error: (error, prev) => `error:${error}:${prev ?? "-"}`,
        success: (data) => `success:${data}`,
      });
    expect(states.map(label)).toEqual([
      "idle",
      "loading:-",
      "loading:1",
      "error:down:-",
      "error:down:1",
      "success:2",
    ]);
  });

  test("assertNever throws for a value the type system ruled out", () => {
    const rogue = { status: "stale" } as unknown as never;
    expect(() => assertNever(rogue)).toThrow('Unexpected value: {"status":"stale"}');
  });
});
