import { expect, test } from "bun:test";
import { typedReply, typedYesNo } from "./typed-reply.ts";

const confirm = { tool_name: "ask_user_confirm", input: { question: "Save the draft?" } };

test("a yes that repeats the offered action counts as a yes", () => {
  for (const text of [
    "ja, speichern",
    "Ja speichern",
    "ja bitte",
    "ja, bitte speichern",
    "yes, save",
  ])
    expect(typedYesNo(text), text).toBe(true);
});

test("a typed yes with the action answers a plain confirmation", () => {
  expect(typedReply(confirm, "ja, speichern")).toEqual({
    kind: "answer",
    output: { confirmed: true },
  });
});

test("a yes with a condition still reaches the agent as a message", () => {
  for (const text of ["ja, aber nur für Ada", "yes but only to Ada"])
    expect(typedYesNo(text), text).toBeNull();
});

test("short go-ahead words count as a yes", () => {
  for (const text of ["los", "na los", "leg los", "passt", "mach", "mach das", "go ahead", "lgtm"])
    expect(typedYesNo(text), text).toBe(true);
});
