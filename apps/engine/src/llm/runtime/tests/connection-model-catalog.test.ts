import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _resetConfigForTests, loadConfig } from "../../../config/loader.ts";
import { loadedOllamaContext, parseConnectionModelCatalog } from "../connection-model-response.ts";
import { connectionQuote, costOfConnectionCalls } from "../connection-pricing.ts";
import { aiConnectionEndpoint } from "../connection-transport.ts";

const endpoint = new URL("https://openrouter.ai/api/v1/models");
function pricing(value: unknown, url = endpoint) {
  const result = parseConnectionModelCatalog(
    "openai",
    { data: [{ id: "fixture", pricing: value }] },
    "fixture",
    url,
  );
  if (result.status !== "ok" || !result.details) throw new Error("missing model");
  return result.details.pricing;
}

describe("provider-reported model metadata", () => {
  test("uses the context allocated to the selected Ollama model, including implicit latest tags", () => {
    const active = {
      models: [
        { name: "registry:5000/team/model:small", context_length: 1024 },
        { name: "registry:5000/team/model:latest", context_length: 8192 },
      ],
    };
    expect(loadedOllamaContext(active, "registry:5000/team/model", 32768)).toBe(8192);
    expect(loadedOllamaContext(active, "registry:5000/team/model:small", null)).toBe(1024);
    expect(loadedOllamaContext(active, "registry:5000/team/model:latest", 4096)).toBe(4096);
    expect(loadedOllamaContext(active, "registry:5000/team/model:other", 32768)).toBeNull();
    for (const context_length of [null, "4096", 0, -1, 1.5, undefined])
      expect(
        loadedOllamaContext({ models: [{ name: "model", context_length }] }, "model", 32768),
      ).toBeNull();
  });

  test("a compatible connection missing its URL cannot send its key to a direct provider", () => {
    for (const kind of ["openai_compatible", "anthropic_compatible", "ollama"] as const) {
      expect(aiConnectionEndpoint({ kind, baseUrl: null, key: "fixture-key" })).toBeNull();
    }
    expect(aiConnectionEndpoint({ kind: "openai", baseUrl: null, key: null })?.baseURL).toBe(
      "https://api.openai.com/v1",
    );
  });

  test("converts gateway token rates to per-million prices and preserves flat request fees", () => {
    const rate = { prompt: "0.000003", completion: "0", request: "0.01" };
    expect(pricing(rate)).toEqual({
      currency: "USD",
      input_per_mtok: 3,
      output_per_mtok: 0,
      per_request: 0.01,
    });
    expect(pricing({ prompt: "3e-6", completion: "0" })?.per_request).toBeNull();
    expect(pricing({ ...rate, request: "unavailable" })).toBeNull();
    expect(pricing(rate, new URL("https://custom.example/v1/models"))).toBeNull();
    for (const prompt of [null, "", false, "-1", "1e999", "USD0.1"])
      expect(pricing({ ...rate, prompt })).toBeNull();
  });

  test("prices each gateway step including its request fee and reported cache rates", () => {
    const source = {
      kind: "openai_compatible" as const,
      baseUrl: "https://openrouter.ai/api/v1",
      key: null,
    };
    const rate = {
      prompt: "0.000003",
      completion: "0.00001",
      request: "0.025",
      input_cache_read: "0.000001",
    };
    const step = {
      prompt_tokens: 1_000_000,
      completion_tokens: 100_000,
      cache_read_tokens: 500_000,
      cache_creation_tokens: 0,
    };
    const quoted = connectionQuote("workspace", "model", source, pricing(rate));
    expect(costOfConnectionCalls(quoted, [step, step])).toEqual({
      currency: "USD",
      price_source: "connection",
      amount: 6.05,
      cache_savings: 2,
    });
    expect(costOfConnectionCalls(quoted, [{ ...step, cache_creation_tokens: 100 }])).toBeNull();
    expect(costOfConnectionCalls(quoted, [{ ...step, prompt_tokens: undefined }])).toBeNull();
  });

  test("only installed Ollama models on local servers have a known zero price", () => {
    const local = new URL("http://localhost:11434/api/show");
    const installed = { model_info: { "general.parameter_count": 450000000 } };
    const details = (payload: unknown, url = local) =>
      parseConnectionModelCatalog("ollama", payload, "model", url);
    expect(details(installed)).toMatchObject({ details: { pricing: { input_per_mtok: 0 } } });
    for (const extra of [{ remote_model: "hosted" }, { remote_host: "https://model.example" }])
      expect(details({ ...installed, ...extra })).toMatchObject({ details: { pricing: null } });
    expect(details(installed, endpoint)).toMatchObject({ details: { pricing: null } });
  });

  test("reports unavailable metadata as unknown and excludes unrelated response fields", () => {
    const expected = {
      model: "m",
      context_tokens: null,
      advertised_tools: null,
      advertised_embeddings: null,
      pricing: null,
    };
    expect(
      parseConnectionModelCatalog(
        "anthropic",
        { data: [{ id: "m", other: "secret" }] },
        "m",
        endpoint,
      ),
    ).toEqual({ status: "ok", models: ["m"], details: expected });
    expect(
      parseConnectionModelCatalog(
        "ollama",
        { model_info: { "vision.context_length": 512 } },
        "m",
        endpoint,
      ),
    ).toEqual({ status: "ok", models: ["m"], details: expected });
    expect(
      parseConnectionModelCatalog(
        "ollama",
        {
          details: { family: "llama" },
          model_info: { "llama.context_length": 4096 },
          capabilities: ["embedding"],
        },
        "m",
        endpoint,
      ),
    ).toMatchObject({
      details: { context_tokens: 4096, advertised_embeddings: true, advertised_tools: false },
    });
  });

  test("includes Gemini embedding-only models on direct lookup and preserves the chat model list", () => {
    const data = {
      models: [
        {
          name: "models/embed",
          supportedGenerationMethods: ["embedContent"],
          inputTokenLimit: 2048,
        },
        { name: "models/chat", supportedGenerationMethods: ["generateContent"] },
      ],
    };
    expect(parseConnectionModelCatalog("gemini", data, undefined, endpoint)).toEqual({
      status: "ok",
      models: ["chat"],
    });
    expect(parseConnectionModelCatalog("gemini", data, "embed", endpoint)).toMatchObject({
      details: { context_tokens: 2048, advertised_embeddings: true, advertised_tools: null },
    });
    expect(parseConnectionModelCatalog("gemini", data, "absent", endpoint)).toEqual({
      status: "model_missing",
    });
  });
});

describe("catalog estimates for gateways without reported prices", () => {
  const dir = mkdtempSync(join(tmpdir(), "subkit-gateway-estimate-"));
  beforeAll(async () => {
    _resetConfigForTests();
    const path = join(dir, "subkit.config.json");
    const url = "postgres://x:y@127.0.0.1:5432/z";
    writeFileSync(path, JSON.stringify({ database: { url } }));
    await loadConfig({ env: { DATABASE_URL: url, NODE_ENV: "test" }, configPathOverride: path });
  });
  afterAll(() => {
    _resetConfigForTests();
    rmSync(dir, { recursive: true, force: true });
  });

  test("a known gateway preset gets a catalog estimate, a custom address never does", () => {
    const step = {
      prompt_tokens: 1_000_000,
      completion_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
    };
    const litellm = {
      kind: "openai_compatible" as const,
      baseUrl: "https://llm.internal.example/v1",
      presetId: "litellm",
      key: null,
    };
    const estimate = costOfConnectionCalls(
      connectionQuote("workspace", "anthropic/claude-haiku-4-5", litellm, null),
      [step],
    );
    expect(estimate?.price_source).toBe("catalog_estimate");
    expect(estimate?.amount).toBeGreaterThan(0);
    const custom = { ...litellm, presetId: null };
    expect(connectionQuote("workspace", "anthropic/claude-haiku-4-5", custom, null)).toBeNull();
    expect(connectionQuote("workspace", "vendor/unknown-1", litellm, null)).toBeNull();
  });

  test("an OpenRouter address without a reported price falls back to the estimate", () => {
    const source = {
      kind: "openai_compatible" as const,
      baseUrl: "https://openrouter.ai/api/v1",
      key: null,
    };
    expect(connectionQuote("workspace", "anthropic/claude-haiku-4-5", source, null)).toMatchObject({
      rate: { price_source: "catalog_estimate" },
      requestFee: 0,
    });
  });
});
