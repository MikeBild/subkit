import { expect, test } from "bun:test";
import { nextSuggestionOf, showsSuggestion } from "./next-suggestion";

test("takes the suggestion of a next_suggestion frame and nothing else", () => {
  expect(nextSuggestionOf({ type: "next_suggestion", suggestion: "Plan the\n next step" })).toBe(
    "Plan the next step",
  );
  expect(nextSuggestionOf({ type: "next_suggestion", suggestion: null })).toBeNull();
  expect(nextSuggestionOf({ type: "next_suggestion", suggestion: "x".repeat(201) })).toBeNull();
  expect(nextSuggestionOf({ type: "text_delta", suggestion: "no" })).toBeNull();
});

test("the chip shows only while nothing runs and no question waits", () => {
  expect(showsSuggestion({ suggestion: "Next", busy: false, openQuestion: false })).toBe(true);
  expect(showsSuggestion({ suggestion: "Next", busy: true, openQuestion: false })).toBe(false);
  expect(showsSuggestion({ suggestion: "Next", busy: false, openQuestion: true })).toBe(false);
  expect(showsSuggestion({ suggestion: null, busy: false, openQuestion: false })).toBe(false);
});
