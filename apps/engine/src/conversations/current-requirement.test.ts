import { describe, expect, test } from "bun:test";
import { describedAnswer } from "./current-requirement.ts";

const OPTIONS = [
  { value: "mon", label: "Team sync", description: "Mon 10:00" },
  { value: "tue", label: "Team sync", description: "Tue 14:00" },
  { value: "solo", label: "Focus time" },
];

function answered(tool_name: string, output: unknown) {
  return {
    tool_name,
    summary: "Which slot?",
    input: { question: "Which slot?", options: OPTIONS },
    output,
  };
}

describe("a picked option keeps its details in the requirement", () => {
  test("two options with the same label and different dates give two different answers", () => {
    const monday = describedAnswer(answered("ask_user_choice", { value: "mon" }));
    const tuesday = describedAnswer(answered("ask_user_choice", { value: "tue" }));
    expect(monday).toBe("Which slot? → Team sync · Mon 10:00");
    expect(tuesday).toBe("Which slot? → Team sync · Tue 14:00");
  });

  test("an option without a description keeps its label alone", () => {
    expect(describedAnswer(answered("ask_user_choice", { value: "solo" }))).toBe(
      "Which slot? → Focus time",
    );
  });

  test("a multi-select joins the picked options with a semicolon", () => {
    expect(describedAnswer(answered("ask_user_multi", { values: ["mon", "tue", "solo"] }))).toBe(
      "Which slot? → Team sync · Mon 10:00; Team sync · Tue 14:00; Focus time",
    );
  });
});
