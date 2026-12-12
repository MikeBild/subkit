import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FixtureRecord } from "../runner.ts";
import { validate } from "../validators/authoring-patch-readiness-order.ts";

const fixture = JSON.parse(
  readFileSync(join(import.meta.dir, "../fixtures/authoring-patch-readiness-order.json"), "utf8"),
) as FixtureRecord;

describe("authoring-patch-readiness-order", () => {
  test("sends a ready ordinary draft directly to grounded preview while retaining engine checks", async () => {
    const result = await validate(fixture);

    expect(result).toEqual({ pass: true });
  });
});
