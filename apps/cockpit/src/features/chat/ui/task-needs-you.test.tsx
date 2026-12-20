import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { renderInRouter } from "@/components/cockpit/patterns/test-utils";
import { TaskNeedsYou } from "./task-needs-you";

const CONVERSATION = "018f4b4a-6d33-7b3a-9c2d-0000000000c1";

const asking = (
  tool: string,
  input: Record<string, unknown>,
  expires = "2099-01-01T00:00:00Z",
) => ({
  status: "awaiting_input",
  messages: [],
  resume_summary: {
    pending_approval: {
      id: "question-1",
      tool_call_id: "call-1",
      tool_name: tool,
      summary: "",
      prompt: { question: "Which report?" },
      expires_at: expires,
    },
  },
  tool_calls: [{ id: "call-1", tool, input: { question: "Which report?", ...input } }],
});

async function show(detail: unknown, permissions = ["conversation:read", "conversation:write"]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData(["conversation", CONVERSATION], detail);
  const session = {
    principal: { id: "person", role_name: "member" },
    tenant: { id: "tenant", timezone: "Europe/Berlin" },
    permissions,
  } as unknown as Bootstrap;
  return renderInRouter(
    <SessionContext.Provider value={session}>
      <QueryClientProvider client={client}>
        <TaskNeedsYou conversationId={CONVERSATION} nextStartAt="2098-01-01T00:00:00Z" />
      </QueryClientProvider>
    </SessionContext.Provider>,
    "en",
  );
}

const has = (markup: string, id: string) => markup.includes(`data-testid="${id}"`);

describe("a task question answered where the person is", () => {
  test("a text question shows its field, the time limit and a way into the task's chat", async () => {
    const markup = await show(asking("ask_user_text", { default: "Weekly" }));
    expect(markup).toContain("Which report?");
    expect(markup).toContain('value="Weekly"');
    expect(markup).toContain("Your answer counts until");
    expect(has(markup, "task-answer-open")).toBe(true);
    expect(markup).toContain(`/chat/${CONVERSATION}`);
  });

  test("a choice uses the same card as the chat", async () => {
    const markup = await show(
      asking("ask_user_choice", {
        options: [
          { value: "a", label: "Alpha" },
          { value: "b", label: "Beta" },
        ],
      }),
    );
    expect(has(markup, "task-answer-choice")).toBe(true);
    expect(markup).toContain("Alpha");
  });

  test("a question that is gone says so instead of offering a dead button", async () => {
    const markup = await show({
      status: "active",
      messages: [],
      tool_calls: [],
      resume_summary: {},
    });
    expect(markup).toContain("This question is no longer open.");
    expect(has(markup, "task-answer-text")).toBe(false);
  });

  test("a person who may only read sees why there is nothing to answer", async () => {
    const markup = await show(asking("ask_user_text", {}), ["conversation:read"]);
    expect(has(markup, "task-answer-elsewhere")).toBe(true);
    expect(has(markup, "task-answer-text")).toBe(false);
  });
});
