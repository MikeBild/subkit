import { describe, expect, test } from "bun:test";
import { ApiError } from "@/api/transport";
import { errorTechnicalRows } from "./error-facts";

const at = new Date("2026-12-04T08:00:00.000Z");

describe("error technical rows", () => {
  test("a refusal keeps the engine's own message in the details", () => {
    const error = new ApiError(
      422,
      { code: "spec_invalid", message: "step 'fetch' has no connector" },
      "t-1",
    );
    const rows = errorTechnicalRows(error, at);
    expect(rows.map((row) => row.key)).toEqual(["code", "message", "http", "request", "time"]);
    expect(rows[1]?.value).toBe("step 'fetch' has no connector");
  });

  test("a generic transport failure adds no message row", () => {
    const rows = errorTechnicalRows(new ApiError(500, null, null), at);
    expect(rows.map((row) => row.key)).toEqual(["code", "http", "request", "time"]);
  });
});
