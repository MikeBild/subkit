import { describe, expect, test } from "bun:test";
import {
  andThen,
  failure,
  isErr,
  isOk,
  mapError,
  mapResult,
  matchResult,
  type Result,
  success,
  unwrapOr,
} from "./result.ts";

const half = (n: number): Result<number, string> => (n % 2 === 0 ? success(n / 2) : failure("odd"));

describe("Result", () => {
  test("success and failure carry their value or error", () => {
    expect(success(1)).toEqual({ ok: true, value: 1 });
    expect(failure("boom")).toEqual({ ok: false, error: "boom" });
  });

  test("guards narrow both branches", () => {
    const good: Result<number, string> = success(2);
    const bad: Result<number, string> = failure("nope");
    expect(isOk(good)).toBe(true);
    expect(isErr(good)).toBe(false);
    expect(isOk(bad)).toBe(false);
    expect(isErr(bad)).toBe(true);
  });

  test("mapResult changes only a success and mapError only a failure", () => {
    expect(mapResult(success(2), (n) => n * 3)).toEqual(success(6));
    expect(mapResult(failure<string>("x"), (n: number) => n * 3)).toEqual(failure("x"));
    expect(mapError(failure("x"), (e) => e.length)).toEqual(failure(1));
    expect(mapError(success(2), (e: string) => e.length)).toEqual(success(2));
  });

  test("andThen chains until the first failure", () => {
    expect(andThen(half(8), half)).toEqual(success(2));
    expect(andThen(half(6), half)).toEqual(failure("odd"));
    expect(andThen(half(5), half)).toEqual(failure("odd"));
  });

  test("unwrapOr and matchResult resolve both branches", () => {
    expect(unwrapOr(half(4), 0)).toBe(2);
    expect(unwrapOr(half(3), 0)).toBe(0);
    const show = (r: Result<number, string>) =>
      matchResult(r, { ok: (n) => `ok:${n}`, err: (e) => `err:${e}` });
    expect(show(half(4))).toBe("ok:2");
    expect(show(half(3))).toBe("err:odd");
  });
});
