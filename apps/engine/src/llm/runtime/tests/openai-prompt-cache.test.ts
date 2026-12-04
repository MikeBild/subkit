import { describe, expect, it } from "bun:test";
import { generateText, type ModelMessage, streamText, tool } from "ai";
import { z } from "zod";
import { usageOf } from "../ai-sdk-model.ts";
import {
  type CacheBlocks,
  OPENAI_PROMPT_CACHE_BREAKPOINT,
  openaiPromptCacheBreakpointSupported,
  toSystemMessages,
} from "../cache-blocks.ts";
import { createStubbedOpenAI as createOpenAI } from "./openai-provider-fixtures.ts";

const blocks = (volatile: string): CacheBlocks => ({
  stable: "STABLE HEAD",
  volatile,
  token_counts: { stable: 2, volatile: 2 },
});

type Body = Record<string, unknown>;

function capturingProvider() {
  const bodies: Body[] = [];
  const provider = createOpenAI({
    apiKey: "test-key",
    fetch: Object.assign(
      async (_url: unknown, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)) as Body);
        return new Response("captured", { status: 400 });
      },
      { preconnect: () => {} },
    ),
  });
  return { provider, bodies };
}

const tools = {
  zeta_tool: tool({
    description: "z",
    inputSchema: z.object({ q: z.string() }),
    execute: async () => "z",
  }),
  alpha_tool: tool({
    description: "a",
    inputSchema: z.object({ q: z.string() }),
    execute: async () => "a",
  }),
};

async function sendTurn(
  model: Parameters<typeof streamText>[0]["model"],
  volatile: string,
  history: ModelMessage[],
): Promise<void> {
  const result = streamText({
    model,
    instructions: toSystemMessages(blocks(volatile), { enabled: false, openaiBreakpoint: true }),
    messages: history,
    allowSystemInMessages: true,
    tools,
    toolOrder: [],
    maxRetries: 0,
    providerOptions: { openai: { promptCacheKey: "subkit-conv-test" } },
    onError: () => {},
  });
  try {
    await result.consumeStream();
  } catch {}
}

function stableMessageOf(body: Body): unknown {
  const items = (body.input ?? body.messages) as Array<{ role: string; content: unknown }>;
  return items[0];
}

describe("OpenAI explicit prompt cache breakpoint", () => {
  it("applies to OpenAI GPT-5.6 and later only", () => {
    expect(openaiPromptCacheBreakpointSupported("openai", "gpt-5.6-sol")).toBe(true);
    expect(openaiPromptCacheBreakpointSupported("openai", "gpt-5.6")).toBe(true);
    expect(openaiPromptCacheBreakpointSupported("openai", "gpt-6.2-astra")).toBe(true);
    expect(openaiPromptCacheBreakpointSupported("openai", "openai/gpt-5.6-terra")).toBe(true);
    expect(openaiPromptCacheBreakpointSupported("openai", "gpt-5.5")).toBe(false);
    expect(openaiPromptCacheBreakpointSupported("openai", "gpt-5")).toBe(false);
    expect(openaiPromptCacheBreakpointSupported("openai", "gpt-4o")).toBe(false);
    expect(openaiPromptCacheBreakpointSupported("anthropic", "gpt-5.6-sol")).toBe(false);
    expect(openaiPromptCacheBreakpointSupported("gateway", "openai/gpt-5.6-sol")).toBe(false);
  });

  it("marks only the stable system message", () => {
    const [head, tail] = toSystemMessages(blocks("tail"), {
      enabled: false,
      openaiBreakpoint: true,
    });
    expect(head!.providerOptions).toEqual({
      openai: { promptCacheBreakpoint: OPENAI_PROMPT_CACHE_BREAKPOINT },
    });
    expect(tail!.providerOptions).toBeUndefined();
    expect(
      toSystemMessages(blocks("tail"), { enabled: false })[0]!.providerOptions,
    ).toBeUndefined();
  });

  for (const endpoint of ["responses", "chat"] as const) {
    it(`reaches the ${endpoint} request body and keeps the cached prefix byte-identical across turns`, async () => {
      const { provider, bodies } = capturingProvider();
      const model = endpoint === "chat" ? provider.chat("gpt-5.6-sol") : provider("gpt-5.6-sol");

      await sendTurn(model, "snapshot at turn one", [{ role: "user", content: "first" }]);
      await sendTurn(model, "snapshot at turn two", [
        { role: "user", content: "first" },
        { role: "assistant", content: "answer" },
        { role: "user", content: "second" },
      ]);

      expect(bodies).toHaveLength(2);
      const [one, two] = bodies as [Body, Body];
      expect(one.prompt_cache_key).toBe("subkit-conv-test");
      expect(stableMessageOf(one)).toEqual({
        role: "developer",
        content: [
          {
            type: endpoint === "chat" ? "text" : "input_text",
            text: "STABLE HEAD",
            prompt_cache_breakpoint: { mode: "explicit" },
          },
        ],
      });
      expect(JSON.stringify(two.tools)).toBe(JSON.stringify(one.tools));
      expect(
        (one.tools as Array<{ name?: string; function?: { name: string } }>).map(
          (t) => t.name ?? t.function?.name,
        ),
      ).toEqual(["alpha_tool", "zeta_tool"]);
      expect(JSON.stringify(stableMessageOf(two))).toBe(JSON.stringify(stableMessageOf(one)));
    });
  }
});

function respondingProvider(body: Body) {
  return createOpenAI({
    apiKey: "test-key",
    fetch: Object.assign(async () => Response.json(body), { preconnect: () => {} }),
  });
}

function responsesBody(details: Record<string, number>): Body {
  return {
    id: "resp_test",
    object: "response",
    created_at: 0,
    model: "gpt-5.6-sol",
    status: "completed",
    output: [
      {
        type: "message",
        id: "msg_test",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text: "ok", annotations: [] }],
      },
    ],
    usage: {
      input_tokens: 48_100,
      input_tokens_details: details,
      output_tokens: 10,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: 48_110,
    },
  };
}

function chatBody(details: Record<string, number>): Body {
  return {
    id: "chat_test",
    object: "chat.completion",
    created: 0,
    model: "gpt-5.6-sol",
    choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 48_100, completion_tokens: 10, prompt_tokens_details: details },
  };
}

describe("usageOf with the OpenAI GPT-5.6 usage shape", () => {
  for (const endpoint of ["responses", "chat"] as const) {
    const modelFor = (details: Record<string, number>) => {
      const provider = respondingProvider(
        endpoint === "chat" ? chatBody(details) : responsesBody(details),
      );
      return endpoint === "chat" ? provider.chat("gpt-5.6-sol") : provider("gpt-5.6-sol");
    };

    it(`reports a ${endpoint} cache write without a read as a real miss`, async () => {
      const result = await generateText({
        model: modelFor({ cached_tokens: 0, cache_write_tokens: 48_100 }),
        prompt: "hi",
      });
      expect(usageOf(result.usage, result.providerMetadata)).toEqual({
        input_tokens: 48_100,
        output_tokens: 10,
        cache_read_tokens: 0,
        cache_creation_tokens: 48_100,
        cache_reported: true,
      });
    });

    it(`reports a ${endpoint} prefix hit as a cache read`, async () => {
      const result = await generateText({
        model: modelFor({ cached_tokens: 40_000, cache_write_tokens: 8_100 }),
        prompt: "hi",
      });
      const usage = usageOf(result.usage, result.providerMetadata);
      expect(usage.cache_read_tokens).toBe(40_000);
      expect(usage.cache_creation_tokens).toBe(8_100);
      expect(usage.cache_reported).toBe(true);
    });
  }
});
