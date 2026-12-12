import { describe, expect, test } from "bun:test";
import { FacetsFlagSchema } from "./collection-facets.ts";

describe("FacetsFlagSchema", () => {
  test("accepts only true and false strings", () => {
    expect(FacetsFlagSchema.parse("false")).toBe("false");
    expect(FacetsFlagSchema.safeParse("1").success).toBe(false);
  });
});
