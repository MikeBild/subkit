import { describe, expect, test } from "bun:test";
import { textHead } from "@shared/clip-graphemes.ts";
import fc from "fast-check";
import { storableJson, storableText } from "./storable-json.ts";

const HIGH = "😀".slice(0, 1);
const LOW = "😀".slice(1);

describe("storableJson", () => {
  test("replaces NUL and half characters in keys and values and keeps whole ones", () => {
    expect(storableJson({ [`k${HIGH}`]: [`a\u0000b`, `${LOW}c`, "😀"], n: 1, z: null })).toEqual({
      "k\uFFFD": ["a\uFFFDb", "\uFFFDc", "😀"],
      n: 1,
      z: null,
    });
  });

  test("returns the same object when nothing has to change", () => {
    const value = { at: new Date(0), list: [{ text: "café 😀" }], gone: undefined };
    expect(storableJson(value)).toBe(value);
  });

  test("a result survives JSON and holds no character Postgres refuses", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), (text) => {
        const stored = storableText(`${HIGH}${text}\u0000${LOW}`);
        expect(stored.isWellFormed()).toBe(true);
        expect(stored).not.toContain("\u0000");
        expect(storableText(stored)).toBe(stored);
      }),
      { seed: 20261231, numRuns: 200 },
    );
  });
});

describe("textHead", () => {
  test("never cuts through a character", () => {
    expect(textHead("ab😀c", 3)).toBe("ab");
    expect(textHead("ab😀c", 4)).toBe("ab😀");
    expect(textHead("ab", 3)).toBe("ab");
  });
});
