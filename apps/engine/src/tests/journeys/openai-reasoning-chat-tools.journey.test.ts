import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { getConfig, installRuntimeConfig } from "../../config/index.ts";
import { conversationMessages } from "../../db/schema/index.ts";
import {
  createHttpTestServer,
  createSecondaryTenant,
  type HttpTestServer,
} from "../../http/tests/setup.ts";
import { createAiConnection } from "../../llm/persistence/connections.ts";
import { replaceAiRoleRoute } from "../../llm/persistence/role-routes.ts";
import {
  anthropicAnswer,
  anthropicStreamAnswer,
  stubProviderHttp,
} from "../../test-helpers/provider-http.ts";

const MODEL = "gpt-6.2-astra";
const KEY = "fixture-openai-reasoning-key";
const ANSWER = "The reasoning model used the tool and answered.";
const ENCRYPTED = "encrypted-reasoning-fixture";

type ResponsesRequest = {
  model: string;
  stream?: boolean;
  store?: boolean;
  include?: string[];
  input: Array<Record<string, unknown>>;
  tools?: Array<{ type: string; name: string; strict?: boolean }>;
};

function sse(events: Array<Record<string, unknown>>): Response {
  return new Response(
    events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}

function responseEnvelope(id: string, output: unknown[], status = "completed") {
  return {
    id,
    object: "response",
    created_at: 1,
    status,
    model: MODEL,
    output,
    usage: {
      input_tokens: 12,
      output_tokens: 8,
      total_tokens: 20,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens_details: { reasoning_tokens: 4 },
    },
  };
}

function toolCallStep(toolName: string): Response {
  const reasoning = {
    type: "reasoning",
    id: "rs_fixture",
    summary: [],
    encrypted_content: ENCRYPTED,
  };
  const call = {
    type: "function_call",
    id: "fc_fixture",
    call_id: "call_fixture",
    name: toolName,
    arguments: "{}",
    status: "completed",
  };
  const done = responseEnvelope("resp_tool_step", [reasoning, call]);
  return sse([
    { type: "response.created", response: responseEnvelope("resp_tool_step", [], "in_progress") },
    { type: "response.output_item.added", output_index: 0, item: { ...reasoning } },
    { type: "response.output_item.done", output_index: 0, item: reasoning },
    { type: "response.output_item.added", output_index: 1, item: { ...call, arguments: "" } },
    {
      type: "response.function_call_arguments.delta",
      item_id: call.id,
      output_index: 1,
      delta: "{}",
    },
    { type: "response.output_item.done", output_index: 1, item: call },
    { type: "response.completed", response: done },
  ]);
}

function answerStep(text: string, stream: boolean): Response {
  const message = {
    type: "message",
    id: "msg_fixture",
    role: "assistant",
    status: "completed",
    content: [{ type: "output_text", text, annotations: [] }],
  };
  const done = responseEnvelope("resp_answer", [message]);
  if (!stream) return Response.json(done);
  return sse([
    { type: "response.created", response: responseEnvelope("resp_answer", [], "in_progress") },
    {
      type: "response.output_item.added",
      output_index: 0,
      item: { ...message, content: [] },
    },
    {
      type: "response.output_text.delta",
      item_id: message.id,
      output_index: 0,
      content_index: 0,
      delta: text,
    },
    {
      type: "response.output_text.done",
      item_id: message.id,
      output_index: 0,
      content_index: 0,
      text,
    },
    { type: "response.output_item.done", output_index: 0, item: message },
    { type: "response.completed", response: done },
  ]);
}

let srv: HttpTestServer;

beforeAll(async () => {
  srv = await createHttpTestServer("openai-reasoning-chat-tools");
});

afterAll(async () => {
  await srv.cleanup();
});

describe("journey: chat on an OpenAI reasoning model that calls a tool", () => {
  test("the turn finishes through the Responses API with reasoning carried between steps", async () => {
    const previous = getConfig();
    const workspace = await createSecondaryTenant(srv, "openai-reasoning");
    const actor = {
      tenant_id: workspace.tenantId,
      actor_type: "user" as const,
      actor_id: workspace.admin.userId,
    };
    const connection = await createAiConnection(srv.db, actor, {
      name: "OpenAI",
      kind: "openai",
      api_key: KEY,
    });
    if (!connection) throw new Error("OpenAI connection fixture failed");
    expect(
      await replaceAiRoleRoute(srv.db, actor, "chat", [
        { connection_id: connection.id, model: MODEL },
      ]),
    ).toBe("saved");

    const streamed: Array<{ pathname: string; body: ResponsesRequest }> = [];
    const other: string[] = [];
    let toolName = "";
    const provider = stubProviderHttp(async (call, request) => {
      const pathname = new URL(call.url).pathname;
      if (pathname !== "/v1/responses") {
        other.push(pathname);
        return Response.json({ error: { message: "unexpected endpoint" } }, { status: 404 });
      }
      const body = (await request.json()) as ResponsesRequest;
      if (!body.stream) return answerStep("Reasoning model chat", false);
      streamed.push({ pathname, body });
      if (streamed.length === 1) {
        toolName = body.tools?.find((tool) => tool.type === "function")?.name ?? "";
        return toolCallStep(toolName);
      }
      return answerStep(ANSWER, true);
    });
    try {
      const config = structuredClone(previous);
      config.llm.provider = null;
      installRuntimeConfig(config);
      const response = await fetch(`${srv.baseUrl}/v1/conversations`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${workspace.admin.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ initial_message: "Look up my workflows, then answer." }),
      });
      expect(response.status).toBe(201);
      const result = (await response.json()) as { conversation: { id: string } };

      expect(other).toEqual([]);
      expect(toolName).not.toBe("");
      expect(streamed.length).toBeGreaterThanOrEqual(2);
      for (const { body } of streamed) {
        expect(body.model).toBe(MODEL);
        expect(body.store).toBe(false);
        expect(body.include).toContain("reasoning.encrypted_content");
        expect(body.tools?.some((tool) => tool.type === "function")).toBe(true);
        expect(JSON.stringify(body.input)).not.toContain("item_reference");
      }
      const followUp = streamed[1]!.body.input;
      expect(followUp).toContainEqual(
        expect.objectContaining({ type: "reasoning", encrypted_content: ENCRYPTED }),
      );
      expect(followUp).toContainEqual(
        expect.objectContaining({ type: "function_call", call_id: "call_fixture", name: toolName }),
      );
      expect(followUp).toContainEqual(
        expect.objectContaining({ type: "function_call_output", call_id: "call_fixture" }),
      );

      const messages = await srv.db
        .select()
        .from(conversationMessages)
        .where(eq(conversationMessages.conversation_id, result.conversation.id));
      expect(messages.filter((message) => message.role === "assistant")).toContainEqual(
        expect.objectContaining({
          model: MODEL,
          content: expect.objectContaining({ text: ANSWER }),
        }),
      );
    } finally {
      provider.restore();
      installRuntimeConfig(previous);
    }
  }, 120_000);
});

describe("journey: choose one of the chat models in the conversation", () => {
  test("only a configured chat model is accepted and the next turn runs on it", async () => {
    const previous = getConfig();
    const workspace = await createSecondaryTenant(srv, "chat-model-choice");
    const actor = {
      tenant_id: workspace.tenantId,
      actor_type: "user" as const,
      actor_id: workspace.admin.userId,
    };
    const openai = await createAiConnection(srv.db, actor, {
      name: "OpenAI",
      kind: "openai",
      api_key: KEY,
    });
    const anthropic = await createAiConnection(srv.db, actor, {
      name: "Anthropic",
      kind: "anthropic",
      api_key: "fixture-anthropic-choice-key",
    });
    if (!openai || !anthropic) throw new Error("AI connection fixtures failed");
    expect(
      await replaceAiRoleRoute(srv.db, actor, "chat", [
        { connection_id: openai.id, model: MODEL },
        { connection_id: anthropic.id, model: "claude-opus-5-5" },
      ]),
    ).toBe("saved");

    const hosts: string[] = [];
    const provider = stubProviderHttp(async (call, request) => {
      const url = new URL(call.url);
      const host = request.headers.get("host")?.replace(/:\d+$/, "") ?? url.hostname;
      const body = (await request.json()) as { model: string; stream?: boolean };
      if (body.stream) hosts.push(`${host}${url.pathname} ${body.model}`);
      if (host === "api.anthropic.com")
        return body.stream
          ? anthropicStreamAnswer(body.model, "Answered by the chosen model.")
          : anthropicAnswer(body.model);
      return answerStep("Answered by the route's first model.", body.stream === true);
    });
    const headers = {
      Authorization: `Bearer ${workspace.admin.apiKey}`,
      "Content-Type": "application/json",
    };
    try {
      const config = structuredClone(previous);
      config.llm.provider = null;
      installRuntimeConfig(config);
      const created = await fetch(`${srv.baseUrl}/v1/conversations`, {
        method: "POST",
        headers,
        body: JSON.stringify({ initial_message: "Say hello." }),
      });
      expect(created.status).toBe(201);
      const { conversation } = (await created.json()) as { conversation: { id: string } };
      expect(hosts.at(-1)).toBe(`api.openai.com/v1/responses ${MODEL}`);

      const refused = await fetch(`${srv.baseUrl}/v1/conversations/${conversation.id}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ model: "gpt-5.6-sol" }),
      });
      expect(refused.status).toBe(422);
      expect(await refused.json()).toMatchObject({ code: "conversation_model_not_configured" });

      const chosen = await fetch(`${srv.baseUrl}/v1/conversations/${conversation.id}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ model: "claude-opus-5-5" }),
      });
      expect(chosen.status).toBe(200);

      const next = await fetch(`${srv.baseUrl}/v1/conversations/${conversation.id}/messages`, {
        method: "POST",
        headers,
        body: JSON.stringify({ message: "And now?" }),
      });
      if (next.status !== 200) console.log("append failed", await next.text());
      expect(next.status).toBe(200);
      expect(hosts.at(-1)).toBe("api.anthropic.com/v1/messages claude-opus-5-5");
    } finally {
      provider.restore();
      installRuntimeConfig(previous);
    }
  }, 120_000);
});
