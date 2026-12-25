import { expect, test } from "bun:test";
import type { ConversationDetail } from "@/api/client";
import { choiceAnswerBody } from "@/api/client";
import { canSendMany, chatChoice, isQuestionTool } from "./choice";

function fixture() {
  return {
    resume_summary: {
      pending_approval: {
        id: "request",
        tool_call_id: "call",
        tool_name: "ask_user_choice",
        expires_at: "2099-01-01T00:00:00Z",
      },
    },
    tool_calls: [
      {
        id: "call",
        tool: "ask_user_choice",
        input: {
          question: "How should I continue?",
          options: [
            { value: "preview", label: "Preview" },
            { value: "cancel", label: "Cancel" },
          ],
        },
      },
    ],
  } as unknown as ConversationDetail;
}
test("binds the choice to its exact pending call and preserves declared options", () => {
  expect(chatChoice(fixture())?.options.map((option) => option.value)).toEqual([
    "preview",
    "cancel",
  ]);
  expect(chatChoice(fixture())?.id).toBe("request");
});
test("does not guess another call or convert other question kinds", () => {
  for (const tool of ["ask_user_confirm", "ask_user_text", "ask_user_form"]) {
    const detail = fixture();
    detail.resume_summary!.pending_approval!.tool_name = tool;
    expect(chatChoice(detail)).toBeNull();
  }
  const detail = fixture();
  detail.tool_calls[0]!.id = "another";
  expect(chatChoice(detail)).toBeNull();
  expect(chatChoice(undefined)).toBeNull();
});
test("rejects malformed or ambiguous options", () => {
  for (const options of [
    [],
    [null, null],
    [
      { value: "same", label: "A" },
      { value: "same", label: "B" },
    ],
  ]) {
    const detail = fixture();
    detail.tool_calls[0]!.input = { question: "Choose", options };
    expect(chatChoice(detail)).toBeNull();
  }
});
test("a multi-select question becomes a choice that takes several answers within its bounds", () => {
  const detail = fixture();
  detail.resume_summary!.pending_approval!.tool_name = "ask_user_multi";
  detail.tool_calls[0]!.tool = "ask_user_multi";
  detail.tool_calls[0]!.input = {
    question: "Which channels?",
    options: [
      { value: "mail", label: "Mail" },
      { value: "slack", label: "Slack" },
      { value: "sms", label: "SMS" },
    ],
    max: 2,
  };
  const choice = chatChoice(detail);
  expect(choice?.multiple).toBe(true);
  expect(choice && canSendMany(choice, 0)).toBe(false);
  expect(choice && canSendMany(choice, 2)).toBe(true);
  expect(choice && canSendMany(choice, 3)).toBe(false);
  expect(chatChoice(fixture())?.multiple).toBe(false);
});
test("each answer kind is sent in the shape the engine validates; skipping cancels", () => {
  expect(choiceAnswerBody({ kind: "one", value: "preview" })).toEqual({
    action: "answer",
    output: { value: "preview" },
  });
  expect(choiceAnswerBody({ kind: "many", values: ["mail", "sms"] })).toEqual({
    action: "answer",
    output: { values: ["mail", "sms"] },
  });
  expect(choiceAnswerBody({ kind: "dismiss" })).toEqual({ action: "cancel" });
});

test("an answered multi-select question reads as answered like the other question kinds", () => {
  for (const tool of ["ask_user_text", "ask_user_choice", "ask_user_multi", "ask_user_form"]) {
    expect(isQuestionTool(tool)).toBe(true);
  }
  expect(isQuestionTool("ask_user_confirm")).toBe(true);
  expect(isQuestionTool("list_workflows")).toBe(false);
  expect(isQuestionTool("run_workflow")).toBe(false);
});

test("a waiting handover is a card of its own, bound to its device step", () => {
  const detail = fixture();
  const handover = {
    device_id: "d1",
    capability: "browser",
    reason: "Sign in to shop.example",
    website: "https://shop.example",
  };
  detail.resume_summary!.pending_approval!.prompt = {
    question: handover.reason,
    kind: "device_handover",
    handover,
  } as never;
  detail.tool_calls[0]!.tool = "browser_handover";
  detail.tool_calls[0]!.created_at = "2026-12-24T10:00:00Z";
  expect(chatChoice(detail)).toMatchObject({
    id: "request",
    toolCallId: "call",
    question: handover.reason,
    handover: { ...handover, askedAt: "2026-12-24T10:00:00Z", limited: false },
  });
  detail.resume_summary!.pending_approval!.prompt = { question: "x", kind: "device_handover" };
  expect(chatChoice(detail)).toBeNull();
});
