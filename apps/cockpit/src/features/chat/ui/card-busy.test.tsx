import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@ui/molecules/tooltip";
import { renderToStaticMarkup } from "react-dom/server";
import type { UiMessage } from "@/api/client";
import { translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import type { ChatApproval } from "../model/approval";
import type { ChatChoice } from "../model/choice";
import { ChatMessage } from "./message";

const approval: ChatApproval = {
  id: "approval",
  toolCallId: "confirm-call",
  question: "Save the draft?",
  description: null,
  savesInactiveWorkflow: false,
  expiresAt: "2030-01-01T00:00:00Z",
};

const choice: ChatChoice = {
  id: "choice",
  toolCallId: "choice-call",
  question: "Which list?",
  options: [
    { value: "issues", label: "Issues" },
    { value: "both", label: "Issues and pull requests" },
  ],
  expiresAt: "2030-01-01T00:00:00Z",
  multiple: false,
  min: 1,
  max: 1,
};

const message = {
  id: "assistant",
  role: "assistant",
  parts: [
    {
      type: "dynamic-tool",
      toolName: "ask_user_confirm",
      toolCallId: "confirm-call",
      state: "input-available",
      input: { question: "Save the draft?" },
    },
    {
      type: "dynamic-tool",
      toolName: "ask_user_choice",
      toolCallId: "choice-call",
      state: "input-available",
      input: { question: "Which list?" },
    },
  ],
  model: null,
  created_at: "2026-12-05T09:00:00Z",
} as unknown as UiMessage;

function render(busyCardId: string | null): string {
  const value = {
    locale: "en",
    preference: "en",
    setPreference() {},
    t: (key, values) => translate("en", key, values),
    tn: (key, count, values) => translatePlural("en", key, count, values),
    dateTime: (date) => String(date),
  } as I18nValue;
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <I18nContext.Provider value={value}>
        <TooltipProvider>
          <ChatMessage
            message={message}
            messageIndex={0}
            pendingApprovalId="approval"
            approval={approval}
            choice={choice}
            form={null}
            onForm={() => {}}
            onChoice={() => {}}
            approvalBusy={busyCardId !== null}
            busyCardId={busyCardId}
            approvalError={false}
            onApproval={() => {}}
            onDecision={() => {}}
            onReauth={() => {}}
            onAutomationAdjust={() => {}}
            onAutomationSingleRun={() => {}}
            onInstruction={() => {}}
            liveReviews={new Set()}
            nameFor={() => null}
            workflowNameFor={() => null}
          />
        </TooltipProvider>
      </I18nContext.Provider>
    </QueryClientProvider>,
  );
}

const processing = (html: string) => html.split("Processing decision…").length - 1;

test("only the card being decided shows that its decision is processing", () => {
  expect(processing(render(null))).toBe(0);
  expect(processing(render("choice"))).toBe(1);
  expect(processing(render("approval"))).toBe(1);
});

const approveButton = (html: string) =>
  html.match(/<button[^>]*data-testid="chat-message-0-approval-approve"[^>]*>/)?.[0] ?? "";

test("while another card is decided the other card waits without claiming to process", () => {
  const html = render("choice");
  expect(approveButton(html)).toMatch(/\sdisabled(=|>|\s)/);
  expect(processing(html)).toBe(1);
});

test("with nothing being decided every card is answerable", () => {
  const html = render(null);
  expect(approveButton(html)).toContain("chat-message-0-approval-approve");
  expect(approveButton(html)).not.toMatch(/\sdisabled(=|>|\s)/);
});
