import { describe, expect, test } from "bun:test";
import { connectorRetirement } from "./connector-retirement";

const NOW = new Date("2026-12-19T12:00:00Z");
const deprecated = (sunset_at: string | null) =>
  connectorRetirement(
    { health_state: "needs_update", health_error_code: "endpoint_deprecated", sunset_at },
    NOW,
  );

describe("connectorRetirement", () => {
  test("a far or undated retirement is announced, not urgent", () => {
    expect(deprecated("2028-03-10T00:00:00Z")).toEqual({ kind: "retiring", urgent: false });
    expect(deprecated(null)).toEqual({ kind: "retiring", urgent: false });
  });

  test("the last 30 days are urgent", () => {
    expect(deprecated("2027-01-18T12:00:00Z")).toEqual({ kind: "retiring", urgent: true });
    expect(deprecated("2027-01-18T12:00:01Z")).toEqual({ kind: "retiring", urgent: false });
  });

  test("a passed date and a removed endpoint are gone", () => {
    expect(deprecated("2026-12-19T12:00:00Z")).toEqual({ kind: "gone", urgent: true });
    expect(
      connectorRetirement(
        { health_state: "needs_update", health_error_code: "endpoint_removed" },
        NOW,
      ),
    ).toEqual({ kind: "gone", urgent: true });
  });

  test("other states have no retirement", () => {
    expect(connectorRetirement({ health_state: "degraded" }, NOW)).toBeNull();
    expect(connectorRetirement({}, NOW)).toBeNull();
  });
});
