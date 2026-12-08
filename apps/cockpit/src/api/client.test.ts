import { afterEach, describe, expect, mock, test } from "bun:test";
import {
  engineTypedAnswer,
  logout,
  respondToChatApproval,
  respondToChatChoice,
  respondToChatForm,
  respondToToolCall,
  respondToToolCallStream,
  sendConversationTurn,
} from "./client";
import { tenantContextHeaders } from "./tenant-context";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function outcomeResponse(input?: RequestInfo | URL): Response {
  const pathId =
    typeof input === "string" ? input.match(/^\/v1\/conversations\/([^/]+)/)?.[1] : null;
  const id = pathId ? decodeURIComponent(pathId) : "conversation-1";
  return new Response(
    `event: outcome\ndata: ${JSON.stringify({ conversation: { id }, result: { status: "active" } })}\n\n`,
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

describe("sendConversationTurn", () => {
  test("refuses a stream event for another conversation before displaying it", async () => {
    globalThis.fetch = mock(
      async () =>
        new Response(
          'event: text_delta\ndata: {"type":"text_delta","conversation_id":"conversation-2","text":"foreign"}\n\n',
          { status: 200, headers: { "content-type": "text/event-stream" } },
        ),
    ) as unknown as typeof fetch;
    const displayed: unknown[] = [];
    await expect(
      sendConversationTurn({ conversationId: "conversation-1", message: "inspect it" }, (event) =>
        displayed.push(event),
      ),
    ).rejects.toMatchObject({ code: "conversation_stream_mismatch" });
    expect(displayed).toHaveLength(0);
  });

  test("refuses a foreign outcome after the create stream announced its identity", async () => {
    globalThis.fetch = mock(
      async () =>
        new Response(
          'event: conversation_started\ndata: {"conversation":{"id":"conversation-1"}}\n\nevent: outcome\ndata: {"conversation":{"id":"conversation-2"},"status":"active"}\n\n',
          { status: 200, headers: { "content-type": "text/event-stream" } },
        ),
    ) as unknown as typeof fetch;
    await expect(sendConversationTurn({ message: "inspect it" })).rejects.toMatchObject({
      code: "conversation_stream_mismatch",
    });
  });
  test("creates a conversation with the shared message, target, and reference contract", async () => {
    const fetchMock = mock(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      outcomeResponse(_input),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await sendConversationTurn({
      message: "inspect it",
      target: { workflow_id: "workflow-1" },
      references: [{ type: "workflow", id: "workflow-1", label: "customer-sync" }],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/v1/conversations");
    expect(JSON.parse(String(init.body))).toEqual({
      initial_message: "inspect it",
      workflow_id: "workflow-1",
      references: [{ type: "workflow", id: "workflow-1", label: "customer-sync" }],
    });
  });

  test("hands the created conversation to the caller before a failing turn ends", async () => {
    globalThis.fetch = mock(
      async () =>
        new Response(
          'event: conversation_started\ndata: {"conversation":{"id":"conversation-9"}}\n\nevent: error\ndata: {"code":"internal","message":"boom"}\n\n',
          { status: 200, headers: { "content-type": "text/event-stream" } },
        ),
    ) as unknown as typeof fetch;
    const events: Array<{ type: string; [key: string]: unknown }> = [];
    await expect(
      sendConversationTurn({ message: "hi" }, (event) => events.push(event)),
    ).rejects.toThrow("boom");
    expect(events).toEqual([
      { type: "conversation_started", conversation: { id: "conversation-9" } },
    ]);
  });

  test("a new conversation sends only the message", async () => {
    const fetchMock = mock(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      outcomeResponse(_input),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await sendConversationTurn({ message: "inspect it" });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ initial_message: "inspect it" });
  });

  test("sends the selected intake ids only when the conversation starts", async () => {
    const fetchMock = mock(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      outcomeResponse(_input),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await sendConversationTurn({
      message: "review these",
      intake_item_ids: ["018f4b4a-6d33-7b3a-9c2d-123456789abc"],
    });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      initial_message: "review these",
      intake_item_ids: ["018f4b4a-6d33-7b3a-9c2d-123456789abc"],
    });
  });

  test("appends through the same API without leaking create-only fields", async () => {
    const fetchMock = mock(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      outcomeResponse(_input),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await sendConversationTurn({
      conversationId: "conversation/1",
      message: "continue",
      references: [{ type: "connector", id: "connector-1", label: "crm" }],
    });

    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/v1/conversations/conversation%2F1/messages");
    expect(JSON.parse(String(init.body))).toEqual({
      message: "continue",
      references: [{ type: "connector", id: "connector-1", label: "crm" }],
    });
  });
});

describe("answering pending conversation questions", () => {
  const question = { id: "question-1", tool_name: "ask_user_text" };
  const blocked = (tool = "ask_user_text") =>
    new Response(
      `event: error\ndata: ${JSON.stringify({ code: "pending_elicitation_blocked", message: "resolve the pending dialog", details: { pending_elicitation: { ...question, tool_name: tool } } })}\n\n`,
      { headers: { "content-type": "text/event-stream" } },
    );

  test("answers the displayed text question through its canonical endpoint", async () => {
    const calls: { path: string; body: unknown }[] = [];
    globalThis.fetch = mock(async (path: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ path: String(path), body: JSON.parse(String(init?.body)) });
      return outcomeResponse();
    }) as unknown as typeof fetch;
    await sendConversationTurn({
      conversationId: "conversation-1",
      message: "ja, aber nur vorbereiten",
      pendingElicitation: question,
    });
    expect(calls).toEqual([
      {
        path: "/v1/conversations/conversation-1/cards/question-1/act",
        body: { action: "answer", output: { text: "ja, aber nur vorbereiten" } },
      },
    ]);
  });

  test("a text question the reader never saw does not take their message as its answer", async () => {
    const fetchMock = mock(async () => blocked());
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await expect(
      sendConversationTurn({
        conversationId: "conversation-1",
        message: "ich sehe hier keinen dialog",
      }),
    ).rejects.toMatchObject({
      code: "pending_elicitation_blocked",
      details: { pending_elicitation: { tool_name: "ask_user_text" } },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("a clear yes answers a confirmation through the endpoint its button uses", async () => {
    const calls: { path: string; body: unknown }[] = [];
    globalThis.fetch = mock(async (path: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ path: String(path), body: JSON.parse(String(init?.body)) });
      return outcomeResponse();
    }) as unknown as typeof fetch;
    await sendConversationTurn({
      conversationId: "conversation-1",
      message: "ja",
      pendingElicitation: { ...question, tool_name: "ask_user_confirm" },
    });
    expect(calls).toEqual([
      {
        path: "/v1/conversations/conversation-1/cards/question-1/act",
        body: { action: "answer", output: { confirmed: true } },
      },
    ]);
  });

  test("any other reply to a confirmation is sent as an ordinary message", async () => {
    const calls: { path: string; body: unknown }[] = [];
    globalThis.fetch = mock(async (path: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ path: String(path), body: JSON.parse(String(init?.body)) });
      return outcomeResponse();
    }) as unknown as typeof fetch;
    await sendConversationTurn({
      conversationId: "conversation-1",
      message: "ja, aber nur an Ada",
      pendingElicitation: { ...question, tool_name: "ask_user_confirm" },
    });
    expect(calls).toEqual([
      {
        path: "/v1/conversations/conversation-1/messages",
        body: { message: "ja, aber nur an Ada" },
      },
    ]);
  });

  test("a typed yes answers the one open confirmation that lets an action run", async () => {
    const calls: { path: string; body: unknown }[] = [];
    globalThis.fetch = mock(async (path: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ path: String(path), body: JSON.parse(String(init?.body)) });
      return outcomeResponse();
    }) as unknown as typeof fetch;
    await sendConversationTurn({
      conversationId: "conversation-1",
      message: "ja",
      pendingElicitation: {
        ...question,
        tool_name: "ask_user_confirm",
        input: {
          question: "Send the reminder?",
          commit_intent: { kind: "execute_confirmed_tool_call" },
        },
      },
    });
    expect(calls).toEqual([
      {
        path: "/v1/conversations/conversation-1/cards/question-1/act",
        body: { action: "answer", output: { confirmed: true } },
      },
    ]);
  });

  test("a typed yes on the final-run card goes to the conversation, which saves, turns on and runs", async () => {
    const calls: { path: string; body: unknown }[] = [];
    globalThis.fetch = mock(async (path: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ path: String(path), body: JSON.parse(String(init?.body)) });
      return outcomeResponse();
    }) as unknown as typeof fetch;
    await sendConversationTurn({
      conversationId: "conversation-1",
      message: "ja, speichern",
      pendingElicitation: {
        ...question,
        tool_name: "ask_user_confirm",
        input: { question: "Save?", commit_intent: { kind: "save_workflow_draft" } },
      },
    });
    expect(calls).toEqual([
      { path: "/v1/conversations/conversation-1/messages", body: { message: "ja, speichern" } },
    ]);
  });

  test("a typed yes never approves a confirmation that needs its link", async () => {
    const calls: { path: string; body: unknown }[] = [];
    globalThis.fetch = mock(async (path: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ path: String(path), body: JSON.parse(String(init?.body)) });
      return outcomeResponse();
    }) as unknown as typeof fetch;
    await sendConversationTurn({
      conversationId: "conversation-1",
      message: "ja",
      pendingElicitation: {
        ...question,
        tool_name: "ask_user_confirm",
        input: { question: "Allow once?", approval_url: "https://subkit.example/approve/1" },
      },
    });
    expect(calls).toEqual([
      { path: "/v1/conversations/conversation-1/messages", body: { message: "ja" } },
    ]);
  });

  test("text typed while a form asks for a secret never leaves the browser", async () => {
    const fetchMock = mock(async () => outcomeResponse());
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await expect(
      sendConversationTurn({
        conversationId: "conversation-1",
        message: "tok-fixture-value",
        pendingElicitation: {
          ...question,
          tool_name: "ask_user_form",
          input: { fields: [{ name: "token", type: "password" }] },
        },
      }),
    ).rejects.toMatchObject({ code: "pending_elicitation_secret" });
    expect(fetchMock).toHaveBeenCalledTimes(0);
  });

  test("a reply naming exactly one option answers a choice", async () => {
    const calls: { path: string; body: unknown }[] = [];
    globalThis.fetch = mock(async (path: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ path: String(path), body: JSON.parse(String(init?.body)) });
      return outcomeResponse();
    }) as unknown as typeof fetch;
    await sendConversationTurn({
      conversationId: "conversation-1",
      message: "Morgen",
      pendingElicitation: {
        ...question,
        tool_name: "ask_user_choice",
        input: {
          options: [
            { value: "today", label: "Heute" },
            { value: "tomorrow", label: "Morgen" },
          ],
        },
      },
    });
    expect(calls).toEqual([
      {
        path: "/v1/conversations/conversation-1/cards/question-1/act",
        body: { action: "answer", output: { value: "tomorrow" } },
      },
    ]);
  });

  test("does not retry a stale or rejected elicitation answer", async () => {
    const fetchMock = mock(
      async () =>
        new Response(
          JSON.stringify({ code: "elicitation_already_resolved", message: "already answered" }),
          { status: 409 },
        ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await expect(
      sendConversationTurn({
        conversationId: "conversation-1",
        message: "Blau",
        pendingElicitation: question,
      }),
    ).rejects.toMatchObject({ status: 409, code: "elicitation_already_resolved" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("never replays an ordinary failure as an answer", async () => {
    const fetchMock = mock(
      async () => new Response('event: error\ndata: {"code":"internal","message":"failed"}\n\n'),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await expect(
      sendConversationTurn({ conversationId: "conversation-1", message: "Blau" }),
    ).rejects.toMatchObject({ code: "internal" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

for (const confirmed of [true, false]) {
  test(`chat approval sends the explicit ${confirmed} decision to the canonical elicitation`, async () => {
    const fetchMock = mock(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      outcomeResponse(_input),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockImplementation(
      async () =>
        new Response(
          'event: message\ndata: {"type":"text_delta","text":"Weiter"}\n\nevent: outcome\ndata: {"conversation":{"id":"conversation/1"}}\n\n',
        ),
    );
    const event = mock(() => {});
    await respondToChatApproval("conversation/1", "elicitation/2", confirmed, event);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/v1/conversations/conversation%2F1/cards/elicitation%2F2/act");
    expect(JSON.parse(String(init.body))).toEqual({ action: "answer", output: { confirmed } });
    expect(event).toHaveBeenCalled();
  });
}
test("a stale approval is surfaced without retrying the decision", async () => {
  const fetchMock = mock(
    async () =>
      new Response(
        JSON.stringify({
          error: { code: "elicitation_already_resolved", message: "Already decided" },
        }),
        { status: 409 },
      ),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await expect(respondToChatApproval("c", "e", true)).rejects.toThrow();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("choice submits exactly the declared value to the canonical request route", async () => {
  const fetchMock = mock(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    outcomeResponse(_input),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await respondToChatChoice("conversation-1", "request-1", { kind: "one", value: "dryrun" });
  await respondToChatChoice("conversation-1", "request-1", { kind: "many", values: ["a", "b"] });
  await respondToChatChoice("conversation-1", "request-1", { kind: "dismiss" });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
  expect(fetchMock.mock.calls[0]?.[0]).toBe("/v1/conversations/conversation-1/cards/request-1/act");
  expect(bodies).toEqual([
    { action: "answer", output: { value: "dryrun" } },
    { action: "answer", output: { values: ["a", "b"] } },
    { action: "cancel" },
  ]);
});

test("form submission and cancellation use the exact pending elicitation endpoint", async () => {
  const fetchMock = mock(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    outcomeResponse(_input),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await respondToChatForm("conversation/1", "form/1", { values: { days: 7, include: false } });
  await respondToChatForm("conversation/1", "form/1", { declined: true });
  expect(fetchMock.mock.calls[0]?.[0]).toBe(
    "/v1/conversations/conversation%2F1/cards/form%2F1/act",
  );
  expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
    action: "answer",
    output: { values: { days: 7, include: false } },
  });
  expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
    action: "answer",
    output: { declined: true },
  });
});

describe("logout", () => {
  test("refreshes a rejected CSRF token once and retries the write", async () => {
    const calls: Array<{ path: string; csrf: string | null }> = [];
    let logoutAttempts = 0;
    globalThis.fetch = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      calls.push({ path, csrf: new Headers(init?.headers).get("x-subkit-csrf") });
      if (path.endsWith("/v1/cockpit/bootstrap")) {
        const tenant = tenantContextHeaders()["x-subkit-tenant"] ?? "tenant-1";
        return Response.json({ tenant: { id: tenant }, csrf_token: "fresh-token" });
      }
      logoutAttempts += 1;
      if (logoutAttempts === 1) {
        return Response.json({ code: "csrf_rejected" }, { status: 403 });
      }
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;

    await logout();

    expect(logoutAttempts).toBe(2);
    expect(calls.at(-1)?.csrf).toBe("fresh-token");
  });

  test("returns the identity provider's logout URL when the engine names one", async () => {
    globalThis.fetch = mock(async () =>
      Response.json({ end_session_url: "https://idp.example/oauth/logout?client_id=c" }),
    ) as unknown as typeof fetch;
    expect(await logout()).toEqual({
      endSessionUrl: "https://idp.example/oauth/logout?client_id=c",
    });
  });

  test("ignores a logout URL that is not https", async () => {
    globalThis.fetch = mock(async () =>
      Response.json({ end_session_url: "javascript:alert(1)" }),
    ) as unknown as typeof fetch;
    expect(await logout()).toEqual({ endSessionUrl: null });
  });

  test("does not retry a write rejected for another reason", async () => {
    let attempts = 0;
    globalThis.fetch = mock(async () => {
      attempts += 1;
      return Response.json({ code: "forbidden" }, { status: 403 });
    }) as unknown as typeof fetch;

    await expect(logout()).rejects.toMatchObject({ status: 403 });
    expect(attempts).toBe(1);
  });
});

describe("card act route", () => {
  const blockedWithAnswer = (id: string) =>
    new Response(
      `event: error\ndata: ${JSON.stringify({
        code: "pending_elicitation_blocked",
        message: "resolve the pending dialog",
        details: { pending_elicitation: { id }, typed_answer: { confirmed: true } },
      })}\n\n`,
      { headers: { "content-type": "text/event-stream" } },
    );

  test("the engine's typed answer for the shown question goes through the act route", async () => {
    const calls: { path: string; body: unknown }[] = [];
    globalThis.fetch = mock(async (path: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ path: String(path), body: JSON.parse(String(init?.body)) });
      return calls.length === 1 ? blockedWithAnswer("question-1") : outcomeResponse(path);
    }) as unknown as typeof fetch;
    await sendConversationTurn({
      conversationId: "conversation-1",
      message: "so machen wir es",
      pendingElicitation: { id: "question-1", tool_name: "ask_user_confirm" },
    });
    expect(calls[1]).toEqual({
      path: "/v1/conversations/conversation-1/cards/question-1/act",
      body: { action: "answer", output: { confirmed: true } },
    });
  });

  test("a short yes for the shown question goes straight through the act route", async () => {
    const calls: { path: string; body: unknown }[] = [];
    globalThis.fetch = mock(async (path: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ path: String(path), body: JSON.parse(String(init?.body)) });
      return outcomeResponse(path);
    }) as unknown as typeof fetch;
    await sendConversationTurn({
      conversationId: "conversation-1",
      message: "passt",
      pendingElicitation: { id: "question-1", tool_name: "ask_user_confirm" },
    });
    expect(calls).toEqual([
      {
        path: "/v1/conversations/conversation-1/cards/question-1/act",
        body: { action: "answer", output: { confirmed: true } },
      },
    ]);
  });

  test("a typed answer for a question the reader never saw is not applied", async () => {
    globalThis.fetch = mock(async () => blockedWithAnswer("other")) as unknown as typeof fetch;
    await expect(
      sendConversationTurn({ conversationId: "conversation-1", message: "passt" }),
    ).rejects.toMatchObject({ code: "pending_elicitation_blocked" });
    expect(engineTypedAnswer(new Error("x"), "other")).toBeNull();
  });

  test("a replayed or refused click surfaces as a card conflict", async () => {
    globalThis.fetch = mock(async () =>
      Response.json({ card: { state: "fulfilled" }, replayed: true, outcome: null }),
    ) as unknown as typeof fetch;
    await expect(respondToChatApproval("c", "e", true)).rejects.toMatchObject({
      status: 409,
      code: "card_already_answered",
    });
    globalThis.fetch = mock(
      async () =>
        new Response(
          `event: data_part\ndata: ${JSON.stringify({ type: "data_part", data_type: "card", payload: { state: "superseded" } })}\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        ),
    ) as unknown as typeof fetch;
    await expect(respondToChatApproval("c", "e", true)).rejects.toMatchObject({
      code: "card_superseded",
    });
  });
});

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
