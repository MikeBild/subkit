import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { seedLlmEnvironment } from "../../../config/llm-env.ts";
import {
  _resetConfigForTests,
  installRuntimeConfig,
  loadConfig,
  setConfigKey,
} from "../../../config/loader.ts";
import { withContext } from "../../../logging/context.ts";
import { testEnv } from "../../../test-helpers/determinism/env.ts";
import {
  buildAnthropicWebSearchTool,
  detectConfiguredProvider,
  initializeModel,
  nativeWebSearchSetting,
  ProviderMisconfiguredError,
  sendsToolInputExamplesNatively,
  withToolInputExamples,
} from "../model-init.ts";
import { workspaceAiAccess } from "../workspace-access.ts";

const SAVED_ENV: Record<string, string | undefined> = {};
const TRACKED = [
  "AI_GATEWAY_API_KEY",
  "NODE_ENV",
  "AI_GATEWAY_MODEL",
  "LLM_PROVIDER",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_MODEL",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "OPENAI_BASE_URL",
  "SUMMARIZE_LLM_PROVIDER",
  "SUMMARIZE_MODEL",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "AZURE_API_KEY",
  "AZURE_MODEL",
  "AZURE_RESOURCE_NAME",
  "AZURE_BASE_URL",
  "AWS_REGION",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "BEDROCK_MODEL",
  "VERTEX_API_KEY",
  "VERTEX_MODEL",
] as const;

function snapshotEnv() {
  for (const k of TRACKED) SAVED_ENV[k] = testEnv[k];
}
function restoreEnv() {
  for (const k of TRACKED) {
    const v = SAVED_ENV[k];
    if (v === undefined) {
      delete testEnv[k];
    } else {
      testEnv[k] = v;
    }
  }
}
function clearEnv() {
  for (const k of TRACKED) delete testEnv[k];
}

const COMPATIBLE_CHAT_TRANSPORT = "subkit-compatible.chat";
const OPENAI_RESPONSES_TRANSPORT = "openai.responses";
function modelTransport(model: unknown): string {
  return (model as { provider: string }).provider;
}

describe("initializeModel", () => {
  let configDir: string | null = null;

  beforeEach(() => {
    snapshotEnv();
    clearEnv();
    _resetConfigForTests();
  });
  afterEach(() => {
    restoreEnv();
    _resetConfigForTests();
    if (configDir) {
      rmSync(configDir, { recursive: true, force: true });
      configDir = null;
    }
  });

  it("returns the mock sentinel when LLM_PROVIDER=mock", async () => {
    testEnv.LLM_PROVIDER = "mock";
    const r = await initializeModel();
    expect(r.provider).toBe("mock");
    expect(r.model).toBe("mock:never-dispatched");
  });

  it("uses a lone Anthropic key with an initialized engine configuration", async () => {
    configDir = mkdtempSync(join(tmpdir(), "subkit-model-init-"));
    const config = await loadConfig({
      configPathOverride: join(configDir, "subkit.config.json"),
      env: { DATABASE_URL: "postgresql://localhost/subkit" },
    });
    installRuntimeConfig(seedLlmEnvironment(config, { ANTHROPIC_API_KEY: "sk-ant-test" }));

    const received: { path: string; key: string | null }[] = [];
    const transport = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        received.push({
          path: new URL(request.url).pathname,
          key: request.headers.get("x-api-key"),
        });
        return Response.json({
          id: "msg-test",
          type: "message",
          role: "assistant",
          model: "claude-sonnet-4-6",
          content: [{ type: "text", text: "ok" }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 3, output_tokens: 1 },
        });
      },
    });
    try {
      await setConfigKey("llm.providers.anthropic.base_url", new URL("/v1", transport.url).href, {
        force: true,
      });
      const result = await initializeModel();
      expect(result.provider).toBe("anthropic");
      expect(result.modelId).not.toBe("");
      const reply = await generateText({ model: result.model, prompt: "Reply with OK." });
      expect(reply.text).toBe("ok");
      expect(received).toEqual([{ path: "/v1/messages", key: "sk-ant-test" }]);
    } finally {
      await transport.stop(true);
    }
    expect(detectConfiguredProvider({ providerEnvVar: "LLM_FALLBACK_PROVIDER" })).toBe(
      "unconfigured",
    );
  });

  it("rejects stored mock in production until the operator enables it", async () => {
    testEnv.NODE_ENV = "production";
    configDir = mkdtempSync(join(tmpdir(), "subkit-model-init-"));
    await loadConfig({
      configPathOverride: join(configDir, "subkit.config.json"),
      env: { DATABASE_URL: "postgresql://localhost/subkit" },
    });
    await setConfigKey("llm.provider", "mock", { force: true });
    await setConfigKey("llm.providers.anthropic.api_key", "sk-ant-test", { force: true });
    await expect(initializeModel()).rejects.toThrow("test responses are disabled");
    const workspace = { id: "tenant-a", origin: "self_hosted" } as const;
    expect(workspaceAiAccess(workspace)).toMatchObject({
      configured: false,
      test_responses: "blocked",
    });

    await setConfigKey("llm.allow_mock", true, { force: true });
    expect((await initializeModel()).provider).toBe("mock");
    expect(workspaceAiAccess(workspace)).toMatchObject({
      configured: true,
      test_responses: "enabled",
    });
  });

  it("rejects a model tenant that differs from the authenticated context", async () => {
    await withContext({ tenant_id: "tenant-a" }, async () => {
      await expect(
        initializeModel({ providerOverride: "mock", tenantId: "tenant-b" }),
      ).rejects.toThrow("do not match");
    });
  });

  it("returns the mock sentinel when providerOverride=mock", async () => {
    const r = await initializeModel({ providerOverride: "mock" });
    expect(r.provider).toBe("mock");
    expect(r.model).toBe("mock:never-dispatched");
  });

  it("prefers gateway mode when both gateway vars are set", async () => {
    testEnv.LLM_PROVIDER = "anthropic";
    testEnv.ANTHROPIC_API_KEY = "sk-ant-test";
    testEnv.AI_GATEWAY_API_KEY = "gw-key";
    testEnv.AI_GATEWAY_MODEL = "anthropic/claude-sonnet-4-5";
    const r = await initializeModel();
    expect(r.provider).toBe("gateway");
    expect(r.modelId).toBe("anthropic/claude-sonnet-4-5");
    expect(r.model).toBe("anthropic/claude-sonnet-4-5");
  });

  it("returns a direct anthropic model when LLM_PROVIDER=anthropic", async () => {
    testEnv.LLM_PROVIDER = "anthropic";
    testEnv.ANTHROPIC_API_KEY = "sk-ant-test";
    testEnv.ANTHROPIC_MODEL = "claude-sonnet-4-5";
    const r = await initializeModel();
    expect(r.provider).toBe("anthropic");
    expect(r.modelId).toBe("claude-sonnet-4-5");
    expect(typeof r.model).toBe("object");
  });

  it("returns a direct openai model when LLM_PROVIDER=openai", async () => {
    testEnv.LLM_PROVIDER = "openai";
    testEnv.OPENAI_API_KEY = "sk-openai-test";
    testEnv.OPENAI_MODEL = "gpt-4.1";
    const r = await initializeModel();
    expect(r.provider).toBe("openai");
    expect(r.modelId).toBe("gpt-4.1");
    expect(typeof r.model).toBe("object");
  });

  it("uses the generic Chat Completions client for an OpenAI-compatible custom base URL", async () => {
    testEnv.LLM_PROVIDER = "openai";
    testEnv.OPENAI_API_KEY = "subkit-compat-test";
    testEnv.OPENAI_MODEL = "qwen-3-32b";
    testEnv.OPENAI_BASE_URL = "https://llm.internal.example/v1";
    const r = await initializeModel();
    expect(r.provider).toBe("openai");
    expect(r.modelId).toBe("qwen-3-32b");
    expect(modelTransport(r.model)).toBe(COMPATIBLE_CHAT_TRANSPORT);
  });

  it("keeps the Responses API for real OpenAI (no base URL) — no regression", async () => {
    testEnv.LLM_PROVIDER = "openai";
    testEnv.OPENAI_API_KEY = "sk-openai-test";
    testEnv.OPENAI_MODEL = "gpt-4.1";
    const r = await initializeModel();
    expect(modelTransport(r.model)).toBe(OPENAI_RESPONSES_TRANSPORT);
  });

  it("sends Azure deployments to the Responses API without server-side storage", async () => {
    const bodies: Array<{ path: string; body: Record<string, unknown> }> = [];
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        bodies.push({
          path: new URL(request.url).pathname,
          body: (await request.json()) as Record<string, unknown>,
        });
        return Response.json({ error: { message: "captured" } }, { status: 400 });
      },
    });
    try {
      testEnv.LLM_PROVIDER = "azure";
      testEnv.AZURE_API_KEY = "azure-test-key";
      testEnv.AZURE_BASE_URL = new URL("/openai", server.url).href;
      testEnv.AZURE_MODEL = "gpt-6.2-astra";
      const r = await initializeModel();
      expect(modelTransport(r.model)).toBe("azure.responses");
      await generateText({ model: r.model, prompt: "Hi", maxRetries: 0 }).catch(
        (error: unknown) => error,
      );
    } finally {
      server.stop(true);
    }
    expect(bodies[0]?.path).toEndWith("/responses");
    expect(bodies[0]?.body.store).toBe(false);
  });

  it("honours providerOverride over env-driven gateway selection", async () => {
    testEnv.AI_GATEWAY_API_KEY = "gw-key";
    testEnv.AI_GATEWAY_MODEL = "anthropic/claude-sonnet-4-5";
    testEnv.OPENAI_API_KEY = "sk-openai-test";
    const r = await initializeModel({
      providerOverride: "openai",
      modelOverride: "gpt-4.1",
    });
    expect(r.provider).toBe("openai");
    expect(r.modelId).toBe("gpt-4.1");
    expect(typeof r.model).toBe("object");
  });

  it("throws when gateway is selected but AI_GATEWAY_MODEL is missing", async () => {
    testEnv.AI_GATEWAY_API_KEY = "gw-key";
    await expect(initializeModel({ providerOverride: "gateway" })).rejects.toBeInstanceOf(
      ProviderMisconfiguredError,
    );
  });

  it("throws when LLM_PROVIDER is set but the matching key is missing", async () => {
    testEnv.LLM_PROVIDER = "anthropic";
    await expect(initializeModel()).rejects.toBeInstanceOf(ProviderMisconfiguredError);
  });

  it("asks for AI access when neither gateway nor a provider is configured", async () => {
    await expect(initializeModel()).rejects.toMatchObject({ code: "ai_access_missing" });
  });

  it("honours providerEnvVar override for mock", async () => {
    testEnv.SUMMARIZE_LLM_PROVIDER = "mock";
    const r = await initializeModel({ providerEnvVar: "SUMMARIZE_LLM_PROVIDER" });
    expect(r.provider).toBe("mock");
    delete testEnv.SUMMARIZE_LLM_PROVIDER;
  });

  it("uses tenant-effective provider selection and credentials", async () => {
    configDir = mkdtempSync(join(tmpdir(), "subkit-model-init-tenant-"));
    await loadConfig({
      env: { DATABASE_URL: "postgres://x", NODE_ENV: "test" },
      configPathOverride: join(configDir, "subkit.config.json"),
    });

    await setConfigKey("llm.provider", "anthropic", { tenantId: "tenant-a", force: true });
    await setConfigKey("llm.api_key", "tenant-ant-key", { tenantId: "tenant-a", force: true });
    await setConfigKey("llm.model", "claude-sonnet-4-5", { tenantId: "tenant-a", force: true });

    expect(detectConfiguredProvider()).toBe("unconfigured");
    expect(detectConfiguredProvider({ tenantId: "tenant-a" })).toBe("anthropic");

    const r = await initializeModel({ tenantId: "tenant-a" });
    expect(r.provider).toBe("anthropic");
    expect(r.modelId).toBe("claude-sonnet-4-5");
    expect(typeof r.model).toBe("object");
  });

  it("native web search follows the tenant-effective setting", async () => {
    configDir = mkdtempSync(join(tmpdir(), "subkit-model-search-policy-"));
    await loadConfig({
      env: { DATABASE_URL: "postgres://x", NODE_ENV: "test" },
      configPathOverride: join(configDir, "subkit.config.json"),
    });
    expect(nativeWebSearchSetting("tenant-a")).toBe(true);
    await setConfigKey("llm.web_search", false, { tenantId: "tenant-a", force: true });
    expect(nativeWebSearchSetting("tenant-a")).toBe(false);
    expect(nativeWebSearchSetting()).toBe(true);
    await setConfigKey("llm.web_search", false, { force: true });
    await setConfigKey("llm.web_search", true, { tenantId: "tenant-a", force: true });
    expect(nativeWebSearchSetting("tenant-a")).toBe(true);
    expect(nativeWebSearchSetting()).toBe(false);
  });

  it("builds the web search tool without any key, so workspace connections can use it", () => {
    for (const key of ["ANTHROPIC_API_KEY"]) delete testEnv[key];
    expect(buildAnthropicWebSearchTool(5)).toMatchObject({
      type: "provider",
      id: "anthropic.web_search_20250305",
      args: { maxUses: 5 },
    });
  });

  it("does not fall back to legacy env vars after config has explicitly cleared a leaf", async () => {
    testEnv.LLM_PROVIDER = "anthropic";
    testEnv.ANTHROPIC_API_KEY = "env-ant-key";
    configDir = mkdtempSync(join(tmpdir(), "subkit-model-init-cleared-"));
    await loadConfig({
      env: {
        DATABASE_URL: "postgres://x",
        NODE_ENV: "test",
        ANTHROPIC_API_KEY: testEnv.ANTHROPIC_API_KEY,
        LLM_PROVIDER: testEnv.LLM_PROVIDER,
      },
      configPathOverride: join(configDir, "subkit.config.json"),
    });

    await setConfigKey("llm.provider", "anthropic", { force: true });
    await setConfigKey("llm.api_key", "", { force: true });

    await expect(initializeModel()).rejects.toBeInstanceOf(ProviderMisconfiguredError);
  });
});

type ModelObject = Pick<MockLanguageModelV4, "doGenerate">;
type CallOptions = Parameters<ModelObject["doGenerate"]>[0];

describe("withToolInputExamples", () => {
  const EXAMPLE = { scope: "global", title: "Backoff on 429" };

  function recordingModel(): { model: MockLanguageModelV4; seen: CallOptions[] } {
    const seen: CallOptions[] = [];
    const model = new MockLanguageModelV4({
      provider: "mock-provider",
      modelId: "mock-model",
      doGenerate: async (options) => {
        seen.push(options);
        return {
          content: [],
          finishReason: { unified: "stop", raw: undefined },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
          warnings: [],
        };
      },
    });
    return { model, seen };
  }

  function callWithExampleTool(): CallOptions {
    return {
      prompt: [{ role: "user", content: [{ type: "text", text: "propose a skill" }] }],
      tools: [
        {
          type: "function",
          name: "propose_skill",
          description: "Propose a skill.",
          inputSchema: { type: "object", properties: {} },
          inputExamples: [{ input: EXAMPLE }],
        },
      ],
    };
  }

  it("names the providers that send input_examples on the wire themselves", () => {
    expect(sendsToolInputExamplesNatively("anthropic", "claude-sonnet-4-6")).toBe(true);
    expect(sendsToolInputExamplesNatively("vertex", "claude-sonnet-4-6")).toBe(true);
    expect(sendsToolInputExamplesNatively("vertex", "gemini-2.5-pro")).toBe(false);
    expect(sendsToolInputExamplesNatively("bedrock", "anthropic.claude-sonnet-4-6")).toBe(false);
    expect(sendsToolInputExamplesNatively("openai", "gpt-5.6")).toBe(false);
    expect(sendsToolInputExamplesNatively("gemini", "gemini-2.5-pro")).toBe(false);
    expect(sendsToolInputExamplesNatively("azure", "gpt-5.6")).toBe(false);
  });

  it("appends the example to the tool description for a provider without native support", async () => {
    const { model, seen } = recordingModel();
    const wrapped = withToolInputExamples(model, "openai", "gpt-5.6") as ModelObject;
    expect(wrapped).not.toBe(model);

    await wrapped.doGenerate(callWithExampleTool());

    const sent = seen[0]!.tools?.[0];
    expect(sent?.type).toBe("function");
    if (sent?.type !== "function") throw new Error("expected a function tool");
    expect(sent.description).toContain("Propose a skill.");
    expect(sent.description).toContain("Input Examples:");
    expect(sent.description).toContain(JSON.stringify(EXAMPLE));
    expect(sent.inputExamples).toBeUndefined();
  });

  it("leaves an Anthropic model untouched so input_examples travel natively", async () => {
    const { model, seen } = recordingModel();
    const passedThrough = withToolInputExamples(model, "anthropic", "claude-sonnet-4-6");
    expect(passedThrough).toBe(model);

    await (passedThrough as ModelObject).doGenerate(callWithExampleTool());

    const sent = seen[0]!.tools?.[0];
    if (sent?.type !== "function") throw new Error("expected a function tool");
    expect(sent.description).toBe("Propose a skill.");
    expect(sent.inputExamples).toEqual([{ input: EXAMPLE }]);
  });

  it("returns a gateway model id unwrapped", () => {
    expect(withToolInputExamples("anthropic/claude-sonnet-4-6", "gateway", "x")).toBe(
      "anthropic/claude-sonnet-4-6",
    );
  });
});
