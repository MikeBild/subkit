import { expect, test } from "bun:test";
import type { ToolPart } from "@/components/ai-elements/tool";
import { askAgainCallId, expiredRequest } from "./expired-request";
import { declinedTail, toolRole } from "./steps";

const part = (toolCallId: string, input: unknown, output: unknown, toolName = "ask_user_choice") =>
  ({
    type: "dynamic-tool",
    toolName,
    toolCallId,
    state: "output-available",
    input,
    output,
  }) as ToolPart;

const expiredOutput = { ok: false, abandoned: true, outcome: "expired", reason: "prompt_expired" };

test("an expired question offers to ask the same question again", () => {
  expect(expiredRequest(part("a", { question: "Which source?" }, expiredOutput))).toEqual({
    question: "Which source?",
  });
  expect(
    expiredRequest(part("b", { workflow: "x" }, { ...expiredOutput, reason: "approval_expired" })),
  ).toEqual({ question: null });
});

test("answered, running and local device requests are not offered again", () => {
  expect(expiredRequest(part("a", { question: "Q" }, { value: "x" }))).toBeNull();
  expect(
    expiredRequest(
      part("a", { question: "Q" }, { ...expiredOutput, reason: "local_confirmation_expired" }),
    ),
  ).toBeNull();
  expect(
    expiredRequest({
      ...part("a", { question: "Q" }, expiredOutput),
      state: "input-available",
    } as ToolPart),
  ).toBeNull();
});

test("only the latest tool call of the conversation becomes an ask-again card", () => {
  const expired = part("old", { question: "Q" }, expiredOutput);
  const later = part("new", {}, { ok: true }, "dry_run_workflow");
  expect(askAgainCallId([expired])).toBe("old");
  expect(askAgainCallId([expired, later])).toBeNull();
  const ctx = {
    pendingToolCallIds: new Set<string>(),
    liveReviews: new Set<string>(),
    origin: "https://engine.example.test",
  };
  expect(toolRole(expired, { ...ctx, askAgainCallId: "old" })).toBe("card");
  expect(toolRole(expired, ctx)).not.toBe("card");
});

const timedOutRun = (reason?: string) =>
  ({
    ...part(
      "run",
      { workflow: "notiz-senden" },
      { status: "timeout", elicitation_id: "e1", ...(reason ? { reason } : {}) },
      "run_workflow",
    ),
    state: "output-denied",
    __skVerdict: { outcome: "denied", confirmationState: "expired" },
  }) as unknown as ToolPart;

test("an expired run confirmation in its stored timeout shape offers to ask again", () => {
  expect(expiredRequest(timedOutRun())).toEqual({ question: null });
  expect(expiredRequest(timedOutRun("approval_expired"))).toEqual({ question: null });
  expect(expiredRequest(timedOutRun("local_confirmation_expired"))).toBeNull();
  expect(
    expiredRequest({
      ...timedOutRun(),
      output: { status: "declined", elicitation_id: "e1" },
    } as ToolPart),
  ).toBeNull();
  expect(askAgainCallId([timedOutRun()])).toBe("run");
});

test("an expired request is offered again instead of reported as not confirmed", () => {
  const messages = [
    { role: "assistant", groups: [{ kind: "tool" as const, tool: timedOutRun(), index: 0 }] },
  ];
  expect(declinedTail(messages)).toBeNull();
  const declined = {
    ...timedOutRun(),
    output: { status: "declined", elicitation_id: "e1" },
  } as ToolPart;
  expect(
    declinedTail([{ role: "assistant", groups: [{ kind: "tool", tool: declined, index: 0 }] }]),
  ).toBe(declined);
});
