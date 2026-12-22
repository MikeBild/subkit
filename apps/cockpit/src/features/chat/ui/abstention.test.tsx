import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@ui/molecules/tooltip";
import { renderToStaticMarkup } from "react-dom/server";
import type { Bootstrap, UiMessage } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { resultRepeatsInput, ToolInput, ToolOutput } from "@/components/ai-elements/tool";
import { translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import type { AbstentionRepeat } from "../model/run-approval";
import { ChatMessage } from "./message";

const session = {
  principal: { display_name: "Mike Bild", email: "mike@example.com", role_name: "admin" },
  permissions: [],
} as unknown as Bootstrap;

const REASON =
  "I can’t read the recorded steps of a task run here, so I can’t build a workflow from them yet.";
const SUGGESTION = "Beschreibe die Schritte des Runs kurz, dann baue ich daraus den Workflow.";
const INPUT = {
  reason: REASON,
  missing_capability: "tool.inspect_task_run",
  suggest_alternative: SUGGESTION,
};
const OUTPUT = { ok: true, data: { abstained: true, ...INPUT } };

const abstention = {
  id: "a1",
  role: "assistant",
  parts: [
    {
      type: "dynamic-tool",
      toolName: "cannot_help",
      toolCallId: "call-1",
      state: "output-available",
      input: INPUT,
      output: OUTPUT,
    },
  ],
  model: null,
  created_at: "2026-12-07T09:00:00Z",
} as unknown as UiMessage;

function i18nFor(locale: "de" | "en"): I18nValue {
  return {
    locale,
    preference: locale,
    setPreference() {},
    t: (key, values) => translate(locale, key, values),
    tn: (key, count, values) => translatePlural(locale, key, count, values),
    dateTime: (date) => String(date),
  } as I18nValue;
}

function render(node: React.ReactNode, locale: "de" | "en" = "de"): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <I18nContext.Provider value={i18nFor(locale)}>
        <SessionContext.Provider value={session}>
          <TooltipProvider>{node}</TooltipProvider>
        </SessionContext.Provider>
      </I18nContext.Provider>
    </QueryClientProvider>,
  );
}

function message(
  onSuggest?: (text: string) => void,
  repeat: AbstentionRepeat | null = null,
): string {
  const scope = globalThis as { window?: unknown };
  const had = "window" in scope;
  const previous = scope.window;
  scope.window = { location: { origin: "https://cockpit.test" } };
  try {
    return messageMarkup(onSuggest, repeat);
  } finally {
    if (had) scope.window = previous;
    else delete scope.window;
  }
}

function messageMarkup(
  onSuggest: ((text: string) => void) | undefined,
  repeat: AbstentionRepeat | null,
): string {
  return render(
    <ChatMessage
      message={abstention}
      messageIndex={0}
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
      onInstruction={() => {}}
      liveReviews={new Set()}
      nameFor={() => null}
      workflowNameFor={() => null}
      repeatedAbstention={() => repeat}
      {...(onSuggest ? { onSuggest } : {})}
    />,
  );
}

describe("an abstention in the chat", () => {
  test("shows only the details when the answer already says reason and suggestion", () => {
    const html = message(() => {}, { reason: true, suggestion: true });
    expect(html).not.toContain(REASON);
    expect(html).not.toContain(SUGGESTION);
    expect(html).not.toContain('data-testid="chat-message-0-cannot-help-0-line"');
    expect(html).not.toContain('data-testid="chat-message-0-cannot-help-0-suggestion"');
    expect(html).toContain('data-testid="chat-message-0-cannot-help-0-technical"');
  });

  test("keeps the suggestion when the answer only repeats the reason", () => {
    const html = message(() => {}, { reason: true, suggestion: false });
    expect(html).not.toContain('data-testid="chat-message-0-cannot-help-0-line"');
    expect(html).toContain('data-testid="chat-message-0-cannot-help-0-suggestion-use"');
  });

  test("reads as the reason, not as the generic line", () => {
    const html = message(() => {});
    expect(html).toContain(REASON);
    expect(html).not.toContain(translate("de", "tool.cannotHelp.line"));
  });

  test("offers the suggestion as a button that fills the composer", () => {
    const html = message(() => {});
    expect(html).toContain('data-testid="chat-message-0-cannot-help-0-suggestion-use"');
    expect(html).toContain(`>${SUGGESTION}</span></button>`);
    expect(html).toContain(
      `aria-label="${translate("de", "tool.cannotHelp.useSuggestion", { text: SUGGESTION })}"`,
    );
  });

  test("without a composer the suggestion stays plain text", () => {
    const html = message();
    expect(html).not.toContain("suggestion-use");
    expect(html).toContain(SUGGESTION);
  });

  test("keeps its details under a quiet “Details” disclosure", () => {
    const html = message(() => {});
    expect(html).toContain('data-testid="chat-message-0-cannot-help-0-technical"');
    expect(html).toContain(">Details</button>");
    expect(html).not.toMatch(/<h[1-6][^>]*>[^<]*Details/);
  });
});

describe("tool details", () => {
  test("a result that repeats the parameters counts as the same payload", () => {
    expect(resultRepeatsInput(INPUT, OUTPUT)).toBe(true);
    expect(resultRepeatsInput(INPUT, { ok: true, data: { abstained: true, reason: "x" } })).toBe(
      false,
    );
    expect(resultRepeatsInput({ id: "a" }, undefined)).toBe(false);
  });

  test("flat values render as a key/value list that wraps at word boundaries", () => {
    const html = render(<ToolOutput output={OUTPUT.data} errorText={undefined} />);
    expect(html).toContain('data-slot="tool-payload-fields"');
    expect(html).toContain("[overflow-wrap:anywhere]");
    expect(html).not.toContain("break-all");
    expect(html).toContain(`>${REASON}</dd>`);
  });

  test("nested values render as JSON that wraps at word boundaries", () => {
    const html = render(<ToolInput input={{ args: { since: "yesterday" } }} />);
    expect(html).toContain('data-slot="tool-payload-json"');
    expect(html).toContain("whitespace-pre-wrap");
    expect(html).not.toContain("break-all");
    expect(html).not.toMatch(/<h4/);
  });
});
