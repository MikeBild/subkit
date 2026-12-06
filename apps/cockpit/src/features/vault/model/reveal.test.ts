import { describe, expect, test } from "bun:test";
import { revealError } from "./reveal";

describe("vault reveal for result surfaces", () => {
  test("a fresh-sign-in refusal asks to sign in again before a 403", () => {
    expect(revealError({ status: 403, code: "reauth_required" })).toBe("reauth");
  });

  test("a 403 is forbidden, any other failure is failed", () => {
    expect(revealError({ status: 403 })).toBe("forbidden");
    expect(revealError({ status: 500 })).toBe("failed");
    expect(revealError(new Error("x"))).toBe("failed");
  });
});
