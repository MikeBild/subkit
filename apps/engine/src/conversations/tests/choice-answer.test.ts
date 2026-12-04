import { expect, test } from "bun:test";
import { resolvedChoiceAnswer, resolvedMultiAnswer } from "../prose-question-answer.ts";

const row = {
  tool_name: "ask_user_choice",
  status: "resolved" as const,
  input: {
    options: [
      { value: "dryrun", label: "Vorschau prüfen" },
      { value: "cancel", label: "Abbrechen" },
    ],
  },
  output: { value: "dryrun" },
};
test("completed choice displays the declared human label", () => {
  expect(resolvedChoiceAnswer(row)).toBe("Vorschau prüfen");
});
test("unanswered, cancelled, unknown and other question types are not completed choices", () => {
  expect(resolvedChoiceAnswer({ ...row, status: "pending" })).toBeNull();
  expect(resolvedChoiceAnswer({ ...row, status: "cancelled" })).toBeNull();
  expect(resolvedChoiceAnswer({ ...row, output: { value: "invented" } })).toBeNull();
  expect(resolvedChoiceAnswer({ ...row, tool_name: "ask_user_confirm" })).toBeNull();
});

const multiRow = {
  tool_name: "ask_user_multi",
  status: "resolved" as const,
  input: {
    options: [{ value: "gmail", label: "Gmail" }, { value: "slack", label: "Slack" }, "Telegram"],
  },
  output: { values: ["gmail", "Telegram", "slack"] },
};
test("completed multi-select displays the chosen labels in answer order", () => {
  expect(resolvedMultiAnswer(multiRow)).toBe("Gmail, Telegram, Slack");
});
test("multi-select keeps an undeclared value verbatim instead of dropping it", () => {
  expect(resolvedMultiAnswer({ ...multiRow, output: { values: ["gmail", "other"] } })).toBe(
    "Gmail, other",
  );
});
test("empty, unanswered, cancelled and other question types give no multi-select text", () => {
  expect(resolvedMultiAnswer({ ...multiRow, output: { values: [] } })).toBeNull();
  expect(resolvedMultiAnswer({ ...multiRow, output: { value: "gmail" } })).toBeNull();
  expect(resolvedMultiAnswer({ ...multiRow, status: "pending" })).toBeNull();
  expect(resolvedMultiAnswer({ ...multiRow, status: "cancelled" })).toBeNull();
  expect(resolvedMultiAnswer({ ...multiRow, tool_name: "ask_user_choice" })).toBeNull();
});
