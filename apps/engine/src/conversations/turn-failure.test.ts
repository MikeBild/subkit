import { describe, expect, test } from "bun:test";
import { APICallError } from "ai";
import { DrizzleQueryError } from "drizzle-orm";
import { HostedResourceCountError, HostedStorageQuotaError } from "../db/hosted-quota-errors.ts";
import { LlmAccessMissing, LlmProviderError, LlmSpendLimitReached } from "../llm/errors.ts";
import { toLlmProviderError } from "../llm/provider-errors.ts";
import {
  describeTurnFailure,
  isTransientTurnFailure,
  LlmTimeoutError,
  providerFailureNotice,
  timeoutPhaseOf,
  turnFailureFramePayload,
} from "./turn-failure.ts";

const now = new Date("2026-09-29T15:00:00.000Z");
const QUOTA_SENTENCE =
  "You have reached your specified API usage limits. You will regain access on 2026-10-01 at 00:00 UTC.";

describe("describeTurnFailure", () => {
  test("a provider quota is typed and carries the time access returns", () => {
    const failure = describeTurnFailure(toLlmProviderError(new Error(QUOTA_SENTENCE)), now);
    expect(failure).toEqual({
      code: "llm_provider_quota_exhausted",
      message: QUOTA_SENTENCE,
      at: "2026-09-29T15:00:00.000Z",
      kind: "quota_exhausted",
      retry_at: "2026-10-01T00:00:00.000Z",
    });
    expect(turnFailureFramePayload(failure)).toEqual({
      code: "llm_provider_quota_exhausted",
      message: QUOTA_SENTENCE,
      details: { kind: "quota_exhausted", retry_at: "2026-10-01T00:00:00.000Z" },
    });
  });

  test("a rate limit with a Retry-After delay says when to try again", () => {
    const failure = describeTurnFailure(
      new LlmProviderError("rate_limit", "429", { retry_after_seconds: 90 }),
      now,
    );
    expect(failure.retry_at).toBe("2026-09-29T15:01:30.000Z");
  });

  test("uses the error envelope's codes for the other provider failures", () => {
    const code = (error: LlmProviderError) => describeTurnFailure(error, now).code;
    expect(code(new LlmProviderError("rate_limit", "429"))).toBe("llm_provider_limited");
    expect(code(new LlmProviderError("overloaded", "Overloaded"))).toBe("llm_provider_unavailable");
    expect(code(new LlmProviderError("other", "connect ECONNREFUSED"))).toBe(
      "llm_provider_unavailable",
    );
    expect(code(new LlmProviderError("context_length_exceeded", "too long"))).toBe(
      "llm_context_too_large",
    );
  });

  test("the installation's own budget is not the provider's", () => {
    expect(describeTurnFailure(new LlmSpendLimitReached(), now).code).toBe(
      "llm_spend_limit_reached",
    );
  });

  test("workspace content quotas retain their safe typed contract through wrapped SQL errors", () => {
    const canary = "turn-quota-private-parameter-canary";
    for (const quota of [new HostedStorageQuotaError(), new HostedResourceCountError()]) {
      const failure = describeTurnFailure(
        new Error(`query parameters: ${canary}`, { cause: quota }),
        now,
      );
      expect(failure.code).toBe(quota.code);
      expect(failure.message).toBe(quota.message);
      expect(turnFailureFramePayload(failure)).toEqual({
        code: quota.code,
        message: quota.message,
      });
      expect(JSON.stringify(failure)).not.toContain(canary);
    }
  });

  test("SQL errors and their wrappers cannot echo rejected content into stream failures", () => {
    const canary = "turn-database-private-content-canary";
    const query = new DrizzleQueryError(
      "insert into conversation_messages values ($1)",
      [canary],
      new Error("invalid byte sequence"),
    );
    for (const error of [query, new Error(`Conversation failed: ${canary}`, { cause: query })]) {
      const failure = describeTurnFailure(error, now);
      expect(failure).toEqual({
        code: "internal",
        message: "The conversation could not be saved.",
        at: now.toISOString(),
      });
      expect(JSON.stringify(turnFailureFramePayload(failure))).not.toContain(canary);
    }
  });

  test("anything else stays internal, with no invented cause", () => {
    const failure = describeTurnFailure(new Error("boom"), now);
    expect(failure).toEqual({ code: "internal", message: "boom", at: "2026-09-29T15:00:00.000Z" });
    expect(turnFailureFramePayload(failure)).toEqual({ code: "internal", message: "boom" });
  });
});

describe("timeouts", () => {
  test("the SDK's step timer is typed by its phase and keeps the budget it enforced", () => {
    const error = new DOMException("Step timeout of 5ms exceeded", "TimeoutError");
    expect(timeoutPhaseOf(error)).toBe("step");
    const failure = describeTurnFailure(error, now);
    expect(failure).toEqual({
      code: "llm_timeout",
      message: "Timed out after 1 s",
      at: "2026-09-29T15:00:00.000Z",
      timeout: { phase: "step", timeout_ms: 5 },
    });
    expect(turnFailureFramePayload(failure)).toEqual({
      code: "llm_timeout",
      message: "Timed out after 1 s",
      details: { phase: "step", timeout_ms: 5 },
    });
  });

  test("first-chunk and chunk timers are told apart by the SDK's label", () => {
    expect(
      timeoutPhaseOf(new DOMException("First chunk timeout of 120000ms exceeded", "TimeoutError")),
    ).toBe("first_chunk");
    expect(
      timeoutPhaseOf(new DOMException("Chunk timeout of 30000ms exceeded", "TimeoutError")),
    ).toBe("chunk");
  });

  test("a stream that went silent says the model stopped responding and for how long", () => {
    const error = new DOMException("Chunk timeout of 180000ms exceeded", "TimeoutError");
    const failure = describeTurnFailure(error, now);
    expect(failure).toEqual({
      code: "llm_timeout",
      message: "The model stopped responding for 180 s",
      at: "2026-09-29T15:00:00.000Z",
      timeout: { phase: "chunk", timeout_ms: 180_000 },
    });
    expect(new LlmTimeoutError("chunk", 1_800_000).message).toBe(
      "The model stopped responding for 1800 s",
    );
    expect(failure.message).not.toMatch(/chunk|stream/i);
  });

  test("AbortSignal.timeout's own reason is the total budget, whose size the reason does not carry", async () => {
    const signal = AbortSignal.timeout(1);
    await new Promise<void>((resolve) =>
      signal.addEventListener("abort", () => resolve(), { once: true }),
    );
    expect(timeoutPhaseOf(signal.reason)).toBe("total");
    const failure = describeTurnFailure(signal.reason, now);
    expect(failure.code).toBe("llm_timeout");
    expect(failure.message).toBe("Timed out");
    expect(failure.timeout).toEqual({ phase: "total", timeout_ms: null });
    expect(turnFailureFramePayload(failure).details).toEqual({ phase: "total" });
  });

  test("the loop's own timeout error names phase and budget in whole seconds", () => {
    const error = new LlmTimeoutError("total", 720_000);
    expect(error.name).toBe("TimeoutError");
    expect(error.message).toBe("Timed out after 720 s");
    expect(timeoutPhaseOf(error)).toBe("total");
    const failure = describeTurnFailure(error, now);
    expect(failure).toEqual({
      code: "llm_timeout",
      message: "Timed out after 720 s",
      at: "2026-09-29T15:00:00.000Z",
      timeout: { phase: "total", timeout_ms: 720_000 },
    });
    expect(turnFailureFramePayload(failure).details).toEqual({
      phase: "total",
      timeout_ms: 720_000,
    });
  });

  test("a sub-second budget rounds up, never to zero", () => {
    expect(new LlmTimeoutError("first_chunk", 200).message).toBe("Timed out after 1 s");
  });

  test("a cancellation is not a timeout", () => {
    const aborted = new DOMException("conversation_cancelled", "AbortError");
    expect(timeoutPhaseOf(aborted)).toBeNull();
    expect(describeTurnFailure(aborted, now).code).toBe("internal");
    expect(timeoutPhaseOf("conversation_cancelled")).toBeNull();
  });
});

test("provider tool schema rejection is not reported as a network outage", () => {
  expect(
    describeTurnFailure(
      new LlmProviderError("other", "tools.159.custom.input_schema: root oneOf is unsupported"),
      now,
    ).code,
  ).toBe("llm_tool_schema_invalid");
  expect(describeTurnFailure(new LlmProviderError("other", "connect ECONNREFUSED"), now).code).toBe(
    "llm_provider_unavailable",
  );
});

const callError = (statusCode: number | undefined, message: string) =>
  new APICallError({
    message,
    url: "https://api.provider.test/v1",
    requestBodyValues: {},
    ...(statusCode ? { statusCode } : {}),
  });

describe("isTransientTurnFailure", () => {
  test.each([
    ["a 503", callError(503, "down"), true],
    ["a typed 502", toLlmProviderError(callError(502, "bad gateway")), true],
    ["an overloaded provider", new LlmProviderError("overloaded", "Overloaded"), true],
    ["no connection", callError(undefined, "Cannot connect to API: ECONNRESET"), true],
    ["a stalled answer", new LlmTimeoutError("chunk", 1_000), true],
    ["the whole turn running out of time", new LlmTimeoutError("total", 1_000), false],
    ["a refused request naming a number", callError(400, "at most 500 items"), false],
    ["a missing model", callError(404, "model_not_found"), false],
    ["a rejected key", callError(401, "invalid key"), false],
    ["an answer cut at its limit", new LlmProviderError("other", "limit of 500 tokens"), false],
    ["an internal error", new Error("timeout of something else"), false],
  ])("%s", (_label, error, transient) => {
    expect(isTransientTurnFailure(error)).toBe(transient);
  });
});

describe("providerFailureNotice", () => {
  const missingModel = new APICallError({
    message: "The model `gpt-unknown` does not exist or you do not have access to it.",
    url: "https://api.openai.com/v1/responses",
    requestBodyValues: {},
    statusCode: 404,
    isRetryable: false,
  });

  test("a missing model gives a short reply that points to the AI settings", () => {
    const de = providerFailureNotice(missingModel, "de");
    const en = providerFailureNotice(missingModel, "en");
    expect(de).toContain("Einstellungen → KI & Modelle");
    expect(de).toContain("Modell");
    expect(en).toContain("Settings → AI & models");
    expect(en).not.toContain("gpt-unknown");
  });

  test("a missing model raised before the provider call is still explained", () => {
    for (const message of [
      "model_not_found: gpt-unknown",
      "The model `gpt-4.1-mini` does not exist or you do not have access to it.",
      "No such languageModel: openai:gpt-4.1-mini",
    ])
      expect(providerFailureNotice(new Error(message), "en")).toContain("configured AI model");
  });

  test("a model that cannot serve the request asks for another model or a fallback", () => {
    const refused = new LlmProviderError("model_unsupported", "function tools unsupported");
    expect(describeTurnFailure(refused, now)).toMatchObject({
      code: "llm_provider_unavailable",
      kind: "model_unsupported",
    });
    expect(providerFailureNotice(refused, "de", null)).toContain("unterstützt diese Anfrage nicht");
    expect(providerFailureNotice(refused, "en", null)).toContain("does not support this request");
  });

  test("a request the provider refused is not reported as an outage", () => {
    const refused = callError(422, "messages.3: unexpected role");
    expect(describeTurnFailure(refused, now)).toMatchObject({
      code: "llm_provider_unavailable",
      kind: "request_refused",
    });
    expect(providerFailureNotice(refused, "en", null)).toContain("refused the request");
    expect(providerFailureNotice(refused, "de", null)).toContain("hat die Anfrage abgelehnt");
    expect(providerFailureNotice(callError(503, "down"), "en", null)).toContain("did not answer");
  });

  test("an unreachable provider points to the provider settings", () => {
    expect(
      providerFailureNotice(new LlmProviderError("other", "connect ECONNREFUSED"), "en"),
    ).toContain("AI provider did not answer");
  });

  test("a workspace without AI access is told where to enter its provider and key", () => {
    const missing = new LlmAccessMissing();
    expect(describeTurnFailure(missing, now)).toEqual({
      code: "ai_access_missing",
      message: missing.message,
      at: "2026-09-29T15:00:00.000Z",
    });
    expect(providerFailureNotice(missing, "de")).toContain("Einstellungen → KI & Modelle");
    expect(providerFailureNotice(missing, "en")).toContain("Settings → AI & models");
  });

  test("quota, rate limits, timeouts and internal failures stay silent", () => {
    expect(providerFailureNotice(toLlmProviderError(new Error(QUOTA_SENTENCE)), "de")).toBeNull();
    expect(providerFailureNotice(new LlmProviderError("rate_limit", "429"), "de")).toBeNull();
    expect(providerFailureNotice(new LlmTimeoutError("total", 1_000), "de")).toBeNull();
    expect(providerFailureNotice(new Error("boom"), "de")).toBeNull();
  });
});

describe("a rejected AI key during a run", () => {
  const rejected = new APICallError({
    message: "invalid x-api-key",
    url: "https://api.anthropic.com/v1/messages",
    requestBodyValues: {},
    statusCode: 401,
    isRetryable: false,
  });

  test("is typed as a rejected key, not as a quota or an unreachable provider", () => {
    expect(describeTurnFailure(rejected, now)).toMatchObject({
      code: "llm_key_rejected",
      kind: "key_rejected",
    });
  });

  test("asks to replace the key in the AI settings, in German and English", () => {
    expect(providerFailureNotice(rejected, "de")).toContain("API-Key");
    expect(providerFailureNotice(rejected, "de")).toContain("Einstellungen → KI & Modelle");
    expect(providerFailureNotice(rejected, "en")).toContain("Replace the key");
    expect(providerFailureNotice(rejected, "en")).toContain("Settings → AI & models");
    expect(providerFailureNotice(rejected, "en")).not.toContain("x-api-key");
  });

  test("links the AI settings when the public address is known", () => {
    expect(providerFailureNotice(rejected, "de", "https://subkit.example.test")).toMatch(
      /neu\.?\s|erneut\. https:\/\/subkit\.example\.test\/cockpit\/settings\?area=ai$/,
    );
    expect(providerFailureNotice(rejected, "en", null)).not.toContain("http");
  });
});

test.each([
  "Invalid JSON payload received. Unknown name \"const\" at 'tools[0].function_declarations[2].parameters': Cannot find field.",
  "tools[0].function_declarations[7].parameters.properties[sort].any_of: not supported",
])("a strict provider tool schema rejection ends as llm_tool_schema_invalid: %s", (message) => {
  expect(describeTurnFailure(new LlmProviderError("other", message), now).code).toBe(
    "llm_tool_schema_invalid",
  );
});
