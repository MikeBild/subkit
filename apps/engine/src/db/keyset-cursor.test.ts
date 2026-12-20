import { describe, expect, test } from "bun:test";
import { InvalidKeysetCursorError, isKeysetCursor, parseKeysetCursor } from "./keyset-cursor.ts";

const ID = "00000000-0000-4000-8000-000000000001";

describe("keyset cursor", () => {
  test.each([
    "2026-12-19T12:00:00.123456Z",
    "2026-12-19T12:00:00Z",
    "2024-02-29T23:59:59.999999Z",
    "2026-01-31T00:00:00.1Z",
  ])("accepts the real instant %s", (ts) => {
    expect(isKeysetCursor(`${ts}|${ID}`)).toBe(true);
    expect(parseKeysetCursor(`${ts}|${ID}`)).toEqual({ ts, id: ID });
  });

  test.each([
    "2026-02-30T00:00:00Z",
    "2026-13-01T00:00:00Z",
    "2026-00-10T00:00:00Z",
    "2026-04-31T00:00:00Z",
    "2026-02-29T00:00:00Z",
    "2026-01-00T00:00:00Z",
    "2026-01-01T24:00:00Z",
    "2026-01-01T23:60:00Z",
    "2026-01-01T23:59:60Z",
    "0000-01-01T00:00:00Z",
  ])("does not treat the impossible instant %s as a usable cursor", (ts) => {
    expect(isKeysetCursor(`${ts}|${ID}`)).toBe(false);
  });

  test.each(["2026-01-01T24:00:00Z", "2026-01-01T23:59:60Z", "2026-02-30T00:00:00Z"])(
    "parses the well-shaped %s as before, leaving validity to its caller",
    (ts) => {
      expect(parseKeysetCursor(`${ts}|${ID}`)).toEqual({ ts, id: ID });
    },
  );

  test.each(["abc|def", "2026-12-19T12:00:00Z", "2026-12-19T12:00:00Z|nope", ""])(
    "refuses the malformed cursor %p",
    (raw) => {
      expect(isKeysetCursor(raw)).toBe(false);
      expect(() => parseKeysetCursor(raw)).toThrow(InvalidKeysetCursorError);
    },
  );
});
