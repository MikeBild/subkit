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
import { stubProviderHttp } from "../../test-helpers/provider-http.ts";

type ChatRequest = {
  model: string;
  stream?: boolean;
  messages: Array<{ role: string; content?: unknown; tool_call_id?: string }>;
  tools?: Array<{ type: string; function: { name: string } }>;
} & Record<string, unknown>;

type GeminiRequest = {
  contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
  tools?: Array<{ functionDeclarations?: Array<{ name: string }> }>;
};

const USAGE = { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 };

function chunks(model: string, deltas: Array<Record<string, unknown>>, finish: string): Response {
  const frames = [
    ...deltas.map((delta) => ({
      id: "chatcmpl-fixture",
      object: "chat.completion.chunk",
      created: 1,
      model,
      choices: [{ index: 0, delta, finish_reason: null }],
    })),
    {
      id: "chatcmpl-fixture",
      object: "chat.completion.chunk",
      created: 1,
      model,
      choices: [{ index: 0, delta: {}, finish_reason: finish }],
    },
    {
      id: "chatcmpl-fixture",
      object: "chat.completion.chunk",
      created: 1,
      model,
      choices: [],
      usage: USAGE,
    },
  ];
  return new Response(
    `${frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join("")}data: [DONE]\n\n`,
    { headers: { "content-type": "text/event-stream" } },
  );
}

function chatAnswer(model: string, text: string, stream: boolean): Response {
  if (stream) return chunks(model, [{ role: "assistant", content: text }], "stop");
  return Response.json({
    id: "chatcmpl-fixture",
    object: "chat.completion",
    created: 1,
    model,
    choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
    usage: USAGE,
  });
}

function geminiFrames(parts: Array<Record<string, unknown>>, stream: boolean): Response {
  const payload = {
    candidates: [{ content: { role: "model", parts }, finishReason: "STOP", index: 0 }],
    usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 8, totalTokenCount: 20 },
    modelVersion: "gemini-4-carbon",
  };
  if (!stream) return Response.json(payload);
  return new Response(`data: ${JSON.stringify(payload)}\n\n`, {
    headers: { "content-type": "text/event-stream" },
  });
}

let srv: HttpTestServer;

beforeAll(async () => {
  srv = await createHttpTestServer("chat-tools-across-providers");
});

afterAll(async () => {
  await srv.cleanup();
});

async function startConversation(apiKey: string, message: string) {
  const response = await fetch(`${srv.baseUrl}/v1/conversations`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ initial_message: message }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { conversation: { id: string } }).conversation.id;
}

async function assistantAnswer(conversationId: string) {
  const rows = await srv.db
    .select({ role: conversationMessages.role, model: conversationMessages.model })
    .from(conversationMessages)
    .where(eq(conversationMessages.conversation_id, conversationId));
  return rows.filter((row) => row.role === "assistant");
}

describe("journey: chat tools on every kind of AI connection", () => {
  test("an OpenAI model name behind a compatible server calls a tool and answers", async () => {
    const model = "gpt-6.2-astra";
    const streamed: ChatRequest[] = [];
    let toolName = "";
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const body = (await request.json()) as ChatRequest;
        if (new URL(request.url).pathname !== "/v1/chat/completions")
          return Response.json({ error: { message: "unexpected endpoint" } }, { status: 404 });
        if (!body.stream) return chatAnswer(model, "Compatible chat", false);
        streamed.push(body);
        if (streamed.length === 1) {
          toolName = body.tools?.find((tool) => tool.type === "function")?.function.name ?? "";
          return chunks(
            model,
            [
              {
                role: "assistant",
                tool_calls: [
                  {
                    index: 0,
                    id: "call_fixture",
                    type: "function",
                    function: { name: toolName, arguments: "{}" },
                  },
                ],
              },
            ],
            "tool_calls",
          );
        }
        return chatAnswer(model, "The compatible server used the tool and answered.", true);
      },
    });
    const previous = getConfig();
    const workspace = await createSecondaryTenant(srv, "compatible-tools");
    const actor = {
      tenant_id: workspace.tenantId,
      actor_type: "user" as const,
      actor_id: workspace.admin.userId,
    };
    try {
      const connection = await createAiConnection(srv.db, actor, {
        name: "LiteLLM",
        kind: "openai_compatible",
        base_url: new URL("/v1", server.url).href,
        api_key: "fixture-compatible-key",
      });
      if (!connection) throw new Error("Compatible connection fixture failed");
      expect(
        await replaceAiRoleRoute(srv.db, actor, "chat", [{ connection_id: connection.id, model }]),
      ).toBe("saved");
      const config = structuredClone(previous);
      config.llm.provider = null;
      config.tenants[workspace.tenantId] = {
        llm: { connection_policy: { allowlist: [{ url: new URL("/v1/*", server.url).href }] } },
      };
      installRuntimeConfig(config);

      const conversationId = await startConversation(
        workspace.admin.apiKey,
        "Look up my workflows, then answer.",
      );

      expect(toolName).not.toBe("");
      expect(streamed.length).toBeGreaterThanOrEqual(2);
      for (const body of streamed) {
        expect(body.model).toBe(model);
        expect(body.tools?.some((tool) => tool.type === "function")).toBe(true);
        expect(body).not.toHaveProperty("store");
        expect(body).not.toHaveProperty("prompt_cache_key");
        expect(body).not.toHaveProperty("promptCacheKey");
        expect(body.reasoning_effort).not.toBe("none");
      }
      expect(streamed[1]!.messages).toContainEqual(
        expect.objectContaining({ role: "tool", tool_call_id: "call_fixture" }),
      );
      expect(await assistantAnswer(conversationId)).toContainEqual(
        expect.objectContaining({ model }),
      );
    } finally {
      server.stop(true);
      installRuntimeConfig(previous);
    }
  }, 120_000);

  test("a Gemini connection calls a tool and answers", async () => {
    const model = "gemini-4-carbon";
    const streamed: GeminiRequest[] = [];
    let toolName = "";
    const provider = stubProviderHttp(async (call, request) => {
      const url = new URL(call.url);
      const body = (await request.json()) as GeminiRequest;
      const stream = url.pathname.endsWith(":streamGenerateContent");
      if (!stream) return geminiFrames([{ text: "Gemini chat" }], false);
      streamed.push(body);
      if (streamed.length === 1) {
        toolName = body.tools?.flatMap((tool) => tool.functionDeclarations ?? [])[0]?.name ?? "";
        return geminiFrames([{ functionCall: { name: toolName, args: {} } }], true);
      }
      return geminiFrames([{ text: "Gemini used the tool and answered." }], true);
    });
    const previous = getConfig();
    const workspace = await createSecondaryTenant(srv, "gemini-tools");
    const actor = {
      tenant_id: workspace.tenantId,
      actor_type: "user" as const,
      actor_id: workspace.admin.userId,
    };
    try {
      const connection = await createAiConnection(srv.db, actor, {
        name: "Gemini",
        kind: "gemini",
        api_key: "fixture-gemini-key",
      });
      if (!connection) throw new Error("Gemini connection fixture failed");
      expect(
        await replaceAiRoleRoute(srv.db, actor, "chat", [{ connection_id: connection.id, model }]),
      ).toBe("saved");
      const config = structuredClone(previous);
      config.llm.provider = null;
      installRuntimeConfig(config);

      const conversationId = await startConversation(
        workspace.admin.apiKey,
        "Look up my workflows, then answer.",
      );

      expect(toolName).not.toBe("");
      expect(streamed.length).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(streamed[1]!.contents)).toContain("functionResponse");
      expect(await assistantAnswer(conversationId)).toContainEqual(
        expect.objectContaining({ model }),
      );
    } finally {
      provider.restore();
      installRuntimeConfig(previous);
    }
  }, 120_000);
});
