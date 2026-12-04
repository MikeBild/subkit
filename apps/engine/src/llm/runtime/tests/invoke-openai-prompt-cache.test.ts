import { describe, expect, it } from "bun:test";
import { generateText } from "ai";
import { AiSdkModel } from "../ai-sdk-model.ts";
import {
  type CacheBlocks,
  OPENAI_PROMPT_CACHE_BREAKPOINT,
  promptCacheKeyForFlow,
} from "../cache-blocks.ts";
import { dispatchCacheHints } from "../invoke.ts";
import { createStubbedOpenAI } from "./openai-provider-fixtures.ts";

type Body = Record<string, unknown>;

const blocks: CacheBlocks = {
  stable: "STABLE HEAD",
  volatile: "VOLATILE TAIL",
  token_counts: { stable: 2, volatile: 2 },
};

const openaiRoute = (primary: string) => ({
  provider: "openai" as const,
  primary,
  tenant_id: "t1",
});

function capturingModel(modelId: string) {
  const bodies: Body[] = [];
  const provider = createStubbedOpenAI({
    apiKey: "test-key",
    fetch: Object.assign(
      async (_url: unknown, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)) as Body);
        return new Response("captured", { status: 400 });
      },
      { preconnect: () => {} },
    ),
  });
  const stubbed = provider(modelId);
  const model = new AiSdkModel({
    defaultModel: modelId,
    generateTextFn: ((opts: Parameters<typeof generateText>[0]) =>
      generateText({ ...opts, model: stubbed })) as typeof generateText,
  });
  return { model, bodies };
}

function stableItemOf(body: Body): unknown {
  return (body.input as Array<unknown>)[0];
}

describe("dispatchCacheHints for non-chat flows", () => {
  it("marks the stable block and keys the cache per tenant and flow on GPT-5.6+", () => {
    const hints = dispatchCacheHints(openaiRoute("gpt-5.6-sol"), "generate", blocks);
    expect(hints.systemMessages[0]!.providerOptions).toEqual({
      openai: { promptCacheBreakpoint: OPENAI_PROMPT_CACHE_BREAKPOINT },
    });
    expect(hints.systemMessages[1]!.providerOptions).toBeUndefined();
    expect(hints.promptCacheKey).toBe(promptCacheKeyForFlow("t1", "generate"));
  });

  it("keeps the key stable per tenant and flow and distinct across them", () => {
    const a = promptCacheKeyForFlow("t1", "generate");
    expect(promptCacheKeyForFlow("t1", "generate")).toBe(a);
    expect(promptCacheKeyForFlow("t2", "generate")).not.toBe(a);
    expect(promptCacheKeyForFlow("t1", "repair")).not.toBe(a);
    expect(a).toMatch(/^subkit-flow-[0-9a-f]{32}$/);
  });

  it("keys older OpenAI models without a breakpoint", () => {
    const hints = dispatchCacheHints(openaiRoute("gpt-5.4"), "generate", blocks);
    expect(hints.systemMessages[0]!.providerOptions).toBeUndefined();
    expect(hints.promptCacheKey).toBe(promptCacheKeyForFlow("t1", "generate"));
  });

  it("leaves Anthropic routes on cache control without an OpenAI key", () => {
    const hints = dispatchCacheHints(
      { provider: "anthropic", primary: "claude-sonnet-4-5", tenant_id: "t1" },
      "generate",
      blocks,
    );
    expect(hints.systemMessages[0]!.providerOptions).toEqual({
      anthropic: { cacheControl: { type: "ephemeral", ttl: "1h" } },
    });
    expect(hints.promptCacheKey).toBeUndefined();
  });
});

describe("the non-chat OpenAI request body", () => {
  it("carries the breakpoint and the flow cache key for generateText", async () => {
    const { model, bodies } = capturingModel("gpt-5.6-sol");
    const hints = dispatchCacheHints(openaiRoute("gpt-5.6-sol"), "generate", blocks);

    await model
      .generateText([...hints.systemMessages, { role: "user", content: "hi" }], {
        promptCacheKey: hints.promptCacheKey!,
      })
      .catch(() => {});

    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.prompt_cache_key).toBe(promptCacheKeyForFlow("t1", "generate"));
    expect(stableItemOf(bodies[0]!)).toEqual({
      role: "developer",
      content: [
        { type: "input_text", text: "STABLE HEAD", prompt_cache_breakpoint: { mode: "explicit" } },
      ],
    });
  });

  it("keeps the structured-output options next to the cache key for generateObject", async () => {
    const { model, bodies } = capturingModel("gpt-5.6-sol");
    const hints = dispatchCacheHints(openaiRoute("gpt-5.6-sol"), "repair", blocks);

    await model
      .generateObject({
        messages: [...hints.systemMessages, { role: "user", content: "hi" }],
        schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
        promptCacheKey: hints.promptCacheKey!,
      })
      .catch(() => {});

    expect(bodies.length).toBeGreaterThan(0);
    const body = bodies[0]!;
    expect(body.prompt_cache_key).toBe(promptCacheKeyForFlow("t1", "repair"));
    expect(JSON.stringify(stableItemOf(body))).toContain('"prompt_cache_breakpoint"');
    expect(JSON.stringify(body.text)).toContain('"strict":false');
  });

  it("sends no cache key when none is given", async () => {
    const { model, bodies } = capturingModel("gpt-5.6-sol");
    await model.generateText([{ role: "user", content: "hi" }]).catch(() => {});
    expect(bodies[0]!.prompt_cache_key).toBeUndefined();
  });
});
