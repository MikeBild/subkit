import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { clipGraphemes, graphemes } from "./clip-graphemes.ts";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const clusters = (value: string) => Array.from(segmenter.segment(value), (part) => part.segment);

const PIECES = [
  "a",
  "Z",
  " ",
  "a\u0301",
  "é",
  "é",
  "ạ̈",
  "👍",
  "👍🏽",
  "👨‍👩‍👧‍👦",
  "👩🏾‍💻",
  "🏳️‍🌈",
  "🇩🇪",
  "🇺🇸",
  "\u{1F1E6}",
  "‍",
  "́",
  "\u{1F3FD}",
  "️",
  "क्षि",
  "한",
  "…",
];

const text = fc
  .array(fc.oneof(fc.constantFrom(...PIECES), fc.string({ unit: "grapheme", maxLength: 3 })), {
    maxLength: 90,
  })
  .map((parts) => parts.join(""));

describe("clipGraphemes", () => {
  test("a text within the limit stays unchanged", () => {
    expect(clipGraphemes("Team sync", 60)).toBe("Team sync");
    expect(clipGraphemes(`${"a".repeat(59)}👨‍👩‍👧‍👦`, 60)).toBe(`${"a".repeat(59)}👨‍👩‍👧‍👦`);
  });

  test("a longer text keeps whole clusters and ends with an ellipsis", () => {
    expect(clipGraphemes(`${"a".repeat(58)}🇩🇪🇩🇪`, 60)).toBe(`${"a".repeat(58)}🇩🇪🇩🇪`);
    expect(clipGraphemes(`${"a".repeat(58)}🇩🇪🇩🇪b`, 60)).toBe(`${"a".repeat(58)}🇩🇪…`);
    expect(clipGraphemes(`${"a".repeat(59)}👍🏽b`, 60)).toBe(`${"a".repeat(59)}…`);
    expect(clipGraphemes("abc", 1)).toBe("…");
    expect(clipGraphemes("abc", 0)).toBe("");
  });

  test("counts visible characters, not code units", () => {
    expect(graphemes("👨‍👩‍👧‍👦🇩🇪é")).toEqual(["👨‍👩‍👧‍👦", "🇩🇪", "é"]);
  });

  test("never splits a grapheme cluster and never exceeds the limit", () => {
    fc.assert(
      fc.property(text, fc.integer({ min: 1, max: 80 }), (input, max) => {
        const source = clusters(input);
        const output = clipGraphemes(input, max);
        const kept = clusters(output);
        expect(kept.length).toBeLessThanOrEqual(max);
        expect(output.isWellFormed()).toBe(true);
        if (source.length <= max) {
          expect(output).toBe(input);
          return;
        }
        expect(kept.at(-1)).toBe("…");
        const body = output.slice(0, -1);
        expect(body).toBe(source.slice(0, max - 1).join(""));
        expect(input.startsWith(body)).toBe(true);
        expect(clusters(body)).toEqual(source.slice(0, max - 1));
      }),
      { seed: 20261106, numRuns: 2000 },
    );
  });
});
