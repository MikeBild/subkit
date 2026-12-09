import { afterEach, describe, expect, mock, test } from "bun:test";
import { respondToToolCall, respondToToolCallStream } from "./client";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function outcomeResponse(path: string): Response {
  const id = decodeURIComponent(path.match(/^\/v1\/conversations\/([^/]+)/)?.[1] ?? "conv-1");
  return new Response(
    `event: outcome\ndata: ${JSON.stringify({ conversation: { id }, result: { status: "active" } })}\n\n`,
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

describe("answering a paused tool call", () => {
  const cards = {
    cards: [
      { id: "card-old", tool_call_id: "call-1", state: "fulfilled" },
      { id: "card-other", tool_call_id: "call-2", state: "open" },
      { id: "card-open", tool_call_id: "call-1", state: "open" },
    ],
  };

  function recordingFetch(): { method: string; path: string; body: unknown }[] {
    const calls: { method: string; path: string; body: unknown }[] = [];
    globalThis.fetch = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input instanceof Request ? new URL(input.url).pathname : input);
      const method = (input instanceof Request ? input.method : init?.method) ?? "GET";
      calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (path.endsWith("/cards"))
        return new Response(JSON.stringify(cards), {
          headers: { "content-type": "application/json" },
        });
      return outcomeResponse(path);
    }) as unknown as typeof fetch;
    return calls;
  }

  test("a payment resume acts on the open card of its tool call", async () => {
    const calls = recordingFetch();
    await respondToToolCallStream("conv-1", "call-1", { confirmed: true });
    expect(calls.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "GET /v1/conversations/conv-1/cards",
      "POST /v1/conversations/conv-1/cards/card-open/act",
    ]);
    expect(calls[1]?.body).toEqual({ action: "answer", output: { confirmed: true } });
  });

  test("an approval without a card id acts on the card of its tool call", async () => {
    const calls = recordingFetch();
    await respondToToolCall("conv-1", "call-1", false);
    expect(calls.at(-1)).toEqual({
      method: "POST",
      path: "/v1/conversations/conv-1/cards/card-open/act",
      body: { action: "answer", output: { approved: false } },
    });
  });

  test("a tool call without a card refuses before acting", async () => {
    const calls = recordingFetch();
    await expect(respondToToolCall("conv-1", "call-9", true)).rejects.toMatchObject({
      status: 404,
      code: "card_not_found",
    });
    expect(calls.map(({ method }) => method)).toEqual(["GET"]);
  });
});
