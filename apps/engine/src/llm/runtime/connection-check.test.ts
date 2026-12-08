import { describe, expect, test } from "bun:test";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import {
  connectionCheckFailure,
  MAX_CHECK_REASON_CHARS,
  smallerConnectionModel,
  suggestionFor,
} from "./connection-check.ts";
import { probeStreamingModel } from "./connection-model.ts";

const KEY = "sk-recorded-secret-0123456789abcdef";

type Dialect = "openai" | "anthropic" | "gemini";

function recorded(status: number, body: unknown): typeof fetch {
  return Object.assign(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    { preconnect: () => {} },
  ) as unknown as typeof fetch;
}

function modelFor(dialect: Dialect, fetchImpl: typeof fetch, id = "probe-model"): LanguageModel {
  const options = { apiKey: KEY, baseURL: "https://provider.test/v1", fetch: fetchImpl };
  if (dialect === "anthropic") return createAnthropic(options)(id);
  if (dialect === "gemini") return createGoogleGenerativeAI(options)(id);
  return createOpenAI(options).chat(id);
}

async function check(dialect: Dialect, fetchImpl: typeof fetch, timeoutMs = 5_000) {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    await probeStreamingModel(modelFor(dialect, fetchImpl), 32, signal);
    return "answered" as const;
  } catch (error) {
    return connectionCheckFailure(error, { timedOut: signal.aborted, timeoutMs, secrets: [KEY] });
  }
}

async function failed(dialect: Dialect, fetchImpl: typeof fetch, timeoutMs?: number) {
  const result = await check(dialect, fetchImpl, timeoutMs);
  if (result === "answered" || result === null) throw new Error("expected the check to fail");
  return result;
}

const OPENAI_QUOTA = {
  error: {
    message:
      "You exceeded your current quota, please check your plan and billing details. For more information on this error, read the docs: https://platform.openai.com/docs/guides/error-codes/api-errors.",
    type: "insufficient_quota",
    param: null,
    code: "insufficient_quota",
  },
};

const geminiQuota = (quotaId: string) => ({
  error: {
    code: 429,
    message:
      "You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits.",
    status: "RESOURCE_EXHAUSTED",
    details: [
      {
        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
        violations: [
          {
            quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_requests",
            quotaId,
          },
        ],
      },
    ],
  },
});

const CASES: ReadonlyArray<{
  provider: string;
  dialect: Dialect;
  status: number;
  body: unknown;
  code: string | null;
}> = [
  {
    provider: "OpenAI wrong key",
    dialect: "openai",
    status: 401,
    body: {
      error: {
        message: `Incorrect API key provided: ${KEY}. You can find your API key at https://platform.openai.com/account/api-keys.`,
        type: "invalid_request_error",
        param: null,
        code: "invalid_api_key",
      },
    },
    code: "ai_connection_key_rejected",
  },
  {
    provider: "OpenAI out of credit",
    dialect: "openai",
    status: 429,
    body: OPENAI_QUOTA,
    code: "ai_connection_quota_exhausted",
  },
  {
    provider: "OpenAI rate limit",
    dialect: "openai",
    status: 429,
    body: {
      error: {
        message:
          "Rate limit reached for gpt-4.1-mini in organization org-recorded on requests per min (RPM): Limit 3, Used 3, Requested 1. Please try again in 20s.",
        type: "requests",
        param: null,
        code: "rate_limit_exceeded",
      },
    },
    code: null,
  },
  {
    provider: "OpenAI unknown model",
    dialect: "openai",
    status: 404,
    body: {
      error: {
        message: "The model `gpt-9` does not exist or you do not have access to it.",
        type: "invalid_request_error",
        param: null,
        code: "model_not_found",
      },
    },
    code: "ai_connection_model_not_found",
  },
  {
    provider: "OpenAI server error",
    dialect: "openai",
    status: 500,
    body: { error: { message: "The server had an error while processing your request." } },
    code: "ai_connection_model_refused",
  },
  {
    provider: "Anthropic wrong key",
    dialect: "anthropic",
    status: 401,
    body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } },
    code: "ai_connection_key_rejected",
  },
  {
    provider: "Anthropic out of credit",
    dialect: "anthropic",
    status: 400,
    body: {
      type: "error",
      error: {
        type: "invalid_request_error",
        message:
          "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.",
      },
    },
    code: "ai_connection_quota_exhausted",
  },
  {
    provider: "Anthropic unknown model",
    dialect: "anthropic",
    status: 404,
    body: { type: "error", error: { type: "not_found_error", message: "model: claude-x" } },
    code: "ai_connection_model_not_found",
  },
  {
    provider: "Anthropic rate limit",
    dialect: "anthropic",
    status: 429,
    body: {
      type: "error",
      error: {
        type: "rate_limit_error",
        message:
          "This request would exceed your organization’s rate limit of 50 requests per minute.",
      },
    },
    code: null,
  },
  {
    provider: "Anthropic at capacity",
    dialect: "anthropic",
    status: 529,
    body: { type: "error", error: { type: "overloaded_error", message: "Overloaded" } },
    code: null,
  },
  {
    provider: "Gemini wrong key",
    dialect: "gemini",
    status: 400,
    body: {
      error: {
        code: 400,
        message: "API key not valid. Please pass a valid API key.",
        status: "INVALID_ARGUMENT",
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.ErrorInfo",
            reason: "API_KEY_INVALID",
            domain: "googleapis.com",
          },
        ],
      },
    },
    code: "ai_connection_key_rejected",
  },
  {
    provider: "Gemini per-minute limit",
    dialect: "gemini",
    status: 429,
    body: geminiQuota("GenerateRequestsPerMinutePerProjectPerModel-FreeTier"),
    code: null,
  },
  {
    provider: "Gemini daily quota",
    dialect: "gemini",
    status: 429,
    body: geminiQuota("GenerateRequestsPerDayPerProjectPerModel-FreeTier"),
    code: "ai_connection_quota_exhausted",
  },
  {
    provider: "Gemini unknown model",
    dialect: "gemini",
    status: 404,
    body: {
      error: {
        code: 404,
        message:
          "models/gemini-9 is not found for API version v1beta, or is not supported for generateContent.",
        status: "NOT_FOUND",
      },
    },
    code: "ai_connection_model_not_found",
  },
  {
    provider: "OpenRouter wrong key",
    dialect: "openai",
    status: 401,
    body: { error: { message: "No auth credentials found", code: 401 } },
    code: "ai_connection_key_rejected",
  },
  {
    provider: "OpenRouter out of credit",
    dialect: "openai",
    status: 402,
    body: {
      error: {
        message: "Insufficient credits. Add more using https://openrouter.ai/settings/credits",
        code: 402,
      },
    },
    code: "ai_connection_quota_exhausted",
  },
  {
    provider: "OpenRouter free daily limit",
    dialect: "openai",
    status: 429,
    body: {
      error: {
        message:
          "Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day",
        code: 429,
      },
    },
    code: "ai_connection_quota_exhausted",
  },
  {
    provider: "OpenRouter unknown model",
    dialect: "openai",
    status: 400,
    body: { error: { message: "acme/unknown is not a valid model ID", code: 400 } },
    code: "ai_connection_model_not_found",
  },
  {
    provider: "Azure wrong key",
    dialect: "openai",
    status: 401,
    body: {
      error: {
        code: "401",
        message:
          "Access denied due to invalid subscription key or wrong API endpoint. Make sure to provide a valid key for an active subscription and use a correct regional API endpoint for your resource.",
      },
    },
    code: "ai_connection_key_rejected",
  },
  {
    provider: "Azure missing deployment",
    dialect: "openai",
    status: 404,
    body: {
      error: {
        code: "DeploymentNotFound",
        message:
          "The API deployment for this resource does not exist. If you created the deployment within the last 5 minutes, please wait a moment and try again.",
      },
    },
    code: "ai_connection_model_not_found",
  },
  {
    provider: "Azure token rate limit",
    dialect: "openai",
    status: 429,
    body: {
      error: {
        code: "429",
        message:
          "Requests to the ChatCompletions_Create Operation under Azure OpenAI API version 2024-02-01 have exceeded token rate limit of your current OpenAI S0 pricing tier. Please retry after 6 seconds.",
      },
    },
    code: null,
  },
  {
    provider: "Azure out of quota",
    dialect: "openai",
    status: 429,
    body: {
      error: {
        code: "insufficient_quota",
        message: "You exceeded your current quota, please check your plan and billing details.",
      },
    },
    code: "ai_connection_quota_exhausted",
  },
  {
    provider: "Ollama model not pulled",
    dialect: "openai",
    status: 404,
    body: {
      error: {
        message: 'model "llama9" not found, try pulling it first',
        type: "api_error",
        param: null,
        code: null,
      },
    },
    code: "ai_connection_model_not_found",
  },
];

describe("model setup check names why the model did not answer", () => {
  for (const recordedCase of CASES) {
    test(`${recordedCase.provider} (HTTP ${recordedCase.status})`, async () => {
      const result = await check(
        recordedCase.dialect,
        recorded(recordedCase.status, recordedCase.body),
      );
      if (recordedCase.code === null) {
        expect(result).toBeNull();
        return;
      }
      expect(result).toMatchObject({ code: recordedCase.code });
      const reason = (result as { reason: string }).reason;
      expect(reason.length).toBeGreaterThan(0);
      expect(reason.length).toBeLessThanOrEqual(MAX_CHECK_REASON_CHARS);
      expect(reason).not.toContain(KEY);
    });
  }

  test("the provider's own words are kept, with keys and URL paths removed", async () => {
    const result = await failed("openai", recorded(401, CASES[0]?.body));
    expect(result.reason).toStartWith("Incorrect API key provided:");
    expect(result.reason).toContain("https://platform.openai.com");
    expect(result.reason).not.toContain("/account/api-keys");
  });

  test("a long provider reason is cut to 300 characters", async () => {
    const result = await failed(
      "openai",
      recorded(500, { error: { message: `Upstream failed: ${"x".repeat(900)}` } }),
    );
    expect(result.code).toBe("ai_connection_model_refused");
    expect(result.reason.length).toBe(MAX_CHECK_REASON_CHARS);
    expect(result.reason.endsWith("…")).toBe(true);
  });

  test("an unreachable server is named with the network reason", async () => {
    const refused = Object.assign(
      async () => {
        throw new TypeError("fetch failed: connect ECONNREFUSED 127.0.0.1:11434");
      },
      { preconnect: () => {} },
    ) as unknown as typeof fetch;
    const result = await failed("openai", refused);
    expect(result.code).toBe("ai_connection_model_refused");
    expect(result.reason).toContain("ECONNREFUSED");
  });

  test("no answer within the time limit is a timeout", async () => {
    const silent = Object.assign(
      (_input: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, rejectWith) => {
          init?.signal?.addEventListener("abort", () => rejectWith(init.signal?.reason));
        }),
      { preconnect: () => {} },
    ) as unknown as typeof fetch;
    const result = await failed("openai", silent, 50);
    expect(result).toEqual({ code: "ai_connection_timeout", reason: "No answer within 1 s." });
  });
});

describe("a smaller model of the same connection", () => {
  const noPrice = () => null;

  test("is the provider's light model when the connection lists it", () => {
    expect(
      smallerConnectionModel({
        kind: "anthropic",
        selected: "claude-sonnet-4-6",
        models: ["claude-sonnet-4-6", "claude-haiku-4-5", "claude-opus-4-7"],
        outputPrice: noPrice,
      }),
    ).toBe("claude-haiku-4-5");
  });

  test("is otherwise the cheapest model that costs less than the selected one", () => {
    const prices: Record<string, number> = {
      "gpt-4.1-mini": 1.6,
      "gpt-4.1-nano": 0.4,
      "gpt-4.1": 8,
    };
    expect(
      smallerConnectionModel({
        kind: "openai",
        selected: "gpt-4.1-mini",
        models: ["gpt-4.1", "gpt-4.1-mini", "gpt-4.1-nano", "text-embedding-3-small"],
        outputPrice: (model) => prices[model] ?? null,
      }),
    ).toBe("gpt-4.1-nano");
  });

  test("falls back to the smallest size tag of a local model server", () => {
    expect(
      smallerConnectionModel({
        kind: "ollama",
        selected: "llama3.1:8b",
        models: ["llama3.1:8b", "llama3.2:3b", "llama3.2:1b", "qwen2.5:14b"],
        outputPrice: noPrice,
      }),
    ).toBe("llama3.2:1b");
  });

  test("is not offered when the connection has only one model", () => {
    expect(
      smallerConnectionModel({
        kind: "openai_compatible",
        selected: "only-model",
        models: ["only-model"],
        outputPrice: noPrice,
      }),
    ).toBeNull();
  });

  test("is not offered when the only candidate is the selected model", () => {
    expect(
      smallerConnectionModel({
        kind: "anthropic",
        selected: "claude-haiku-4-5",
        models: ["claude-haiku-4-5", "claude-haiku-4-5-20251001"],
        outputPrice: noPrice,
      }),
    ).toBeNull();
  });

  test("a free variant links to the provider's terms", () => {
    const selected = "meta-llama/llama-3.3-70b";
    const model = smallerConnectionModel({
      kind: "openai_compatible",
      selected,
      models: [selected, "meta-llama/llama-3.3-70b:free"],
      outputPrice: (id) => (id === selected ? 0.4 : null),
    });
    expect(model).toBe("meta-llama/llama-3.3-70b:free");
    expect(suggestionFor(model ?? "")).toEqual({
      suggested_model: "meta-llama/llama-3.3-70b:free",
      suggested_model_terms_url: "https://openrouter.ai/terms",
    });
  });
});
