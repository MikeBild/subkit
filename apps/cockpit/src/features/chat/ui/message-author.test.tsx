import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@ui/molecules/tooltip";
import { renderToStaticMarkup } from "react-dom/server";
import type { Bootstrap, UiMessage } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { ChatMessage } from "./message";

const session = {
  principal: { display_name: "Mike Bild", email: "mike@example.com", role_name: "admin" },
  permissions: [],
} as unknown as Bootstrap;

const chatMessage = (id: string, texts: readonly string[], role = "user") =>
  ({
    id,
    role,
    parts: texts.map((text) => ({ type: "text", text })),
    model: null,
    created_at: "2026-12-05T09:00:00Z",
  }) as unknown as UiMessage;

const i18n = {
  locale: "en",
  preference: "en",
  setPreference() {},
  t: (key, values) => translate("en", key, values),
  tn: (key, count, values) => translatePlural("en", key, count, values),
  dateTime: (date) => String(date),
} as I18nValue;

function render(message: UiMessage, continued: boolean, signedIn = true): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <I18nContext.Provider value={i18n}>
        <SessionContext.Provider value={signedIn ? session : null}>
          <TooltipProvider>
            <ChatMessage
              message={message}
              messageIndex={0}
              continued={continued}
              pendingApprovalId={null}
              approval={null}
              choice={null}
              form={null}
              onForm={() => {}}
              onChoice={() => {}}
              approvalBusy={false}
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
        </SessionContext.Provider>
      </I18nContext.Provider>
    </QueryClientProvider>,
  );
}

const avatars = (html: string) =>
  [...html.matchAll(/data-slot="chat-bubble-author"[^>]*>(.*?)<\/span><\/span>/g)].map((match) =>
    (match[1] ?? "").replace(/<[^>]+>/g, ""),
  );

const gutters = (html: string) => html.split('data-slot="chat-bubble-gutter"').length - 1;

test("a user message shows the user's initials beside its first bubble", () => {
  const html = render(chatMessage("u1", ["Send me the invoices"]), false);
  expect(avatars(html)).toEqual(["MB"]);
  expect(gutters(html)).toBe(0);
});

test("a continued user bubble does not repeat the avatar", () => {
  const html = render(chatMessage("u2", ["And mark overdue ones red"]), true);
  expect(avatars(html)).toEqual([]);
  expect(gutters(html)).toBe(1);
});

test("only the first of several user bubbles in one message carries the avatar", () => {
  const html = render(chatMessage("u3", ["First", "Second"]), false);
  expect(avatars(html)).toEqual(["MB"]);
  expect(gutters(html)).toBe(1);
});

test("without a named session the avatar falls back to the member initial", () => {
  const html = render(chatMessage("u4", ["Hello"]), false, false);
  expect(avatars(html)).toEqual(["M"]);
});

test("assistant bubbles keep the app mark and never show the user's avatar", () => {
  const html = render(chatMessage("a1", ["Sure"], "assistant"), false);
  expect(avatars(html)).toEqual([]);
  expect(html).toContain('data-slot="app-mark"');
});
