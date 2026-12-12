import { describe, expect, it } from "bun:test";
import { generateText, type LanguageModel, Output, streamText, tool } from "ai";
import { z } from "zod";
import {
  compatibleLanguageModel,
  connectionOpenAiWireApi,
  envOpenAiWireApi,
  openAiLanguageModel,
} from "../openai-language-model.ts";
import { createStubbedOpenAI } from "./openai-provider-fixtures.ts";

type Captured = { url: string; body: Record<string, unknown> };

function capturingProvider(baseURL = "https://api.openai.com/v1") {
  const requests: Captured[] = [];
  const endpoint = {
    baseURL,
    apiKey: "test-key",
    fetch: Object.assign(
      async (url: unknown, init?: RequestInit) => {
        requests.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return new Response(JSON.stringify({ error: { message: "captured" } }), {
          status: 400,
          headers: { "content-type": "application/json" },
        });
      },
      { preconnect: () => {} },
    ),
  };
  const provider = createStubbedOpenAI(endpoint);
  return { provider, endpoint, requests };
}

const tools = {
  lookup: tool({
    description: "Look something up",
    inputSchema: z.object({ q: z.string() }),
    execute: async () => "ok",
  }),
};

async function callWithTools(model: LanguageModel) {
  await generateText({ model, prompt: "Find it.", tools, maxRetries: 0 }).catch(
    (error: unknown) => error,
  );
}

describe("wire API selection", () => {
  it("uses the Responses API for every OpenAI connection, also behind a proxy", () => {
    expect(connectionOpenAiWireApi("openai")).toBe("responses");
  });

  it("uses Chat Completions for OpenAI-compatible connections", () => {
    expect(connectionOpenAiWireApi("openai_compatible")).toBe("chat_completions");
    expect(connectionOpenAiWireApi("ollama")).toBe("chat_completions");
  });

  it("uses the Responses API on the environment path unless OPENAI_BASE_URL leaves OpenAI", () => {
    expect(envOpenAiWireApi(undefined)).toBe("responses");
    expect(envOpenAiWireApi("https://api.openai.com/v1")).toBe("responses");
    expect(envOpenAiWireApi("http://localhost:8000/v1")).toBe("chat_completions");
    expect(envOpenAiWireApi("not a url")).toBe("chat_completions");
  });
});

describe("openAiLanguageModel", () => {
  it("sends function tools for gpt-6.2-astra to the Responses API without server-side storage", async () => {
    const { provider, endpoint, requests } = capturingProvider();
    await callWithTools(openAiLanguageModel(provider, endpoint, "gpt-6.2-astra", "responses"));
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(new URL(request!.url).pathname).toBe("/v1/responses");
    expect(request!.body.model).toBe("gpt-6.2-astra");
    expect(request!.body.store).toBe(false);
    expect(request!.body.include).toContain("reasoning.encrypted_content");
    expect(request!.body.tools).toEqual([
      expect.objectContaining({ type: "function", name: "lookup" }),
    ]);
  });

  it("keeps explicit OpenAI provider options next to the storage default", async () => {
    const { provider, endpoint, requests } = capturingProvider();
    await generateText({
      model: openAiLanguageModel(provider, endpoint, "gpt-6.2-astra", "responses"),
      prompt: "Hi",
      maxRetries: 0,
      providerOptions: { openai: { promptCacheKey: "tenant:conversation" } },
    }).catch((error: unknown) => error);
    expect(requests[0]!.body.store).toBe(false);
    expect(requests[0]!.body.prompt_cache_key).toBe("tenant:conversation");
  });

  it("documents the original failure: Chat Completions refuses function tools for gpt-6.2-astra", async () => {
    const { provider, requests } = capturingProvider();
    const error = await generateText({
      model: provider.chat("gpt-6.2-astra"),
      prompt: "Find it.",
      tools,
      maxRetries: 0,
    }).catch((caught: unknown) => caught);
    expect(String(error)).toContain("use the Responses API instead");
    expect(requests).toHaveLength(0);
  });

  it("keeps Chat Completions for compatible servers and sends no storage option", async () => {
    const { provider, endpoint, requests } = capturingProvider("http://localhost:8000/v1");
    await callWithTools(openAiLanguageModel(provider, endpoint, "llama-4", "chat_completions"));
    expect(new URL(requests[0]!.url).pathname).toBe("/v1/chat/completions");
    expect(requests[0]!.body).not.toHaveProperty("store");
  });

  it("serves an OpenAI model name behind a compatible proxy without OpenAI's model rules", async () => {
    const { provider, endpoint, requests } = capturingProvider("http://litellm.local/v1");
    await callWithTools(
      openAiLanguageModel(provider, endpoint, "gpt-6.2-astra", "chat_completions"),
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]!.body.model).toBe("gpt-6.2-astra");
    expect(requests[0]!.body.tools).toEqual([
      expect.objectContaining({
        type: "function",
        function: expect.objectContaining({ name: "lookup" }),
      }),
    ]);
  });

  it("keeps OpenAI-only options and a disabled reasoning level away from compatible servers", async () => {
    const { provider, endpoint, requests } = capturingProvider("http://ollama.local/v1");
    await generateText({
      model: openAiLanguageModel(provider, endpoint, "qwen3", "chat_completions"),
      prompt: "Hi",
      maxRetries: 0,
      reasoning: "none",
      providerOptions: { openai: { promptCacheKey: "tenant:conversation", store: false } },
    }).catch((error: unknown) => error);
    const body = requests[0]!.body;
    expect(body).not.toHaveProperty("prompt_cache_key");
    expect(body).not.toHaveProperty("promptCacheKey");
    expect(body).not.toHaveProperty("store");
    expect(body).not.toHaveProperty("reasoning_effort");
    expect(body.stream_options ?? null).toBeNull();
  });

  it("passes an enabled reasoning level and the JSON schema strictness to compatible servers", async () => {
    const { provider, endpoint, requests } = capturingProvider("http://vllm.local/v1");
    await generateText({
      model: openAiLanguageModel(provider, endpoint, "gpt-oss-120b", "chat_completions"),
      prompt: "Hi",
      maxRetries: 0,
      reasoning: "high",
      output: Output.object({ schema: z.object({ answer: z.string() }) }),
      providerOptions: { openai: { strictJsonSchema: false } },
    }).catch((error: unknown) => error);
    const body = requests[0]!.body as {
      reasoning_effort?: string;
      response_format?: { type: string; json_schema?: { strict?: boolean } };
    };
    expect(body.reasoning_effort).toBe("high");
    expect(body.response_format?.type).toBe("json_schema");
    expect(body.response_format?.json_schema?.strict).toBe(false);
  });

  it("accepts a compatible stream that ends without a finish reason, like the OpenAI client", async () => {
    const chunk = {
      id: "part",
      object: "chat.completion.chunk",
      created: 1,
      model: "local-model",
      choices: [{ index: 0, delta: { role: "assistant", content: "OK" }, finish_reason: null }],
    };
    const model = compatibleLanguageModel(
      {
        baseURL: "http://ollama.local/v1",
        apiKey: "test-key",
        fetch: Object.assign(
          async () =>
            new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
              headers: { "content-type": "text/event-stream" },
            }),
          { preconnect: () => {} },
        ),
      },
      "local-model",
    );
    const result = streamText({ model, prompt: "Hi", maxRetries: 0 });
    const parts: string[] = [];
    for await (const part of result.fullStream) parts.push(part.type);
    expect(await result.text).toBe("OK");
    expect(parts).not.toContain("error");
    expect(await result.finishReason).toBe("interrupted");
  });
});
