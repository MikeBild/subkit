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

test("the playbook's own next action wins over a model suggestion, and a dismissal hides it", () => {
  const base = { suggestion: "Run it once", busy: false, openQuestion: false };
  expect(showsSuggestion({ ...base, playbookNextAction: true })).toBe(false);
  expect(showsSuggestion({ ...base, playbookNextAction: false })).toBe(true);
  expect(showsSuggestion({ ...base, dismissed: true })).toBe(false);
  expect(showsSuggestion({ ...base, openQuestion: true, playbookNextAction: false })).toBe(false);
});

test("a suggestion carrying an identifier never becomes a chip", () => {
  const base = { busy: false, openQuestion: false };
  expect(
    showsSuggestion({
      ...base,
      suggestion: "approve job run in 3bb3420d-af6a-4953-b221-924e5805691d",
    }),
  ).toBe(false);
  expect(showsSuggestion({ ...base, suggestion: "Freigabe ansehen" })).toBe(true);
});
