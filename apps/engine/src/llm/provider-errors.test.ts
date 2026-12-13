import { describe, expect, it } from "bun:test";
import { APICallError, RetryError, UnsupportedFunctionalityError } from "ai";
import { LlmProviderError } from "./errors.ts";
import {
  buildProviderErrorDetails,
  classifyProviderError,
  isFallbackEligible,
  isToolSchemaError,
  shouldFallBack,
  toLlmProviderError,
} from "./provider-errors.ts";

function providerCallError(statusCode: number, message: string): APICallError {
  return new APICallError({
    message,
    url: "https://provider.example.com/v1/messages",
    requestBodyValues: {},
    statusCode,
    isRetryable: false,
  });
}

describe("provider-errors", () => {
  it("a 429 for an exhausted quota or a 402 is no credit left, a per-minute 429 stays a rate limit", () => {
    expect(
      classifyProviderError(
        providerCallError(
          429,
          "You exceeded your current quota, please check your plan and billing details.",
        ),
      ),
    ).toBe("quota_exhausted");
    expect(classifyProviderError(providerCallError(402, "Insufficient credits."))).toBe(
      "quota_exhausted",
    );
    expect(
      classifyProviderError(
        providerCallError(429, "Rate limit reached for gpt-4.1-mini on requests per min (RPM)."),
      ),
    ).toBe("rate_limit");
  });

  it("a 401 or 403 during a run means the key was rejected, whatever the text says", () => {
    for (const status of [401, 403]) {
      for (const message of [
        "invalid x-api-key",
        "insufficient_quota: check your plan and billing details",
        "rate limit reached for requests",
        "Service temporarily unavailable",
      ]) {
        const err = providerCallError(status, message);
        expect(classifyProviderError(err)).toBe("key_rejected");
        expect(isFallbackEligible(err)).toBe(false);
        expect(toLlmProviderError(err).kind).toBe("key_rejected");
      }
    }
  });

  it("a rejected key wrapped by the SDK retry is still recognized by its status", () => {
    const err = new RetryError({
      message: "Failed after 3 attempts",
      reason: "maxRetriesExceeded",
      errors: [providerCallError(401, "Unauthorized")],
    });
    expect(classifyProviderError(err)).toBe("key_rejected");
  });

  it("a key-like word without a 401 or 403 is not a rejected key", () => {
    expect(classifyProviderError({ message: "invalid api key" })).toBe("other");
    expect(classifyProviderError(providerCallError(400, "Unauthorized model"))).toBe("other");
  });

  it("classifies provider usage-limit wording as quota_exhausted", () => {
    expect(
      classifyProviderError({
        message: "You have reached your specified API usage limits. Try again later.",
      }),
    ).toBe("quota_exhausted");
    expect(isFallbackEligible({ message: "specified API usage limits" })).toBe(true);
  });

  it("extracts retry_at from regain-access wording", () => {
    const details = buildProviderErrorDetails({
      statusCode: 429,
      message:
        "You have reached your specified API usage limits. You will regain access on 2026-05-01 at 00:00 UTC.",
    });
    expect(details).toEqual({
      upstream_status: 429,
      retry_at: "2026-05-01T00:00:00.000Z",
    });
  });

  it("keeps the provider's Retry-After header as the wait in seconds", () => {
    const now = Date.parse("2026-12-03T10:00:00.000Z");
    expect(
      buildProviderErrorDetails(
        { statusCode: 429, message: "rate limited", responseHeaders: { "Retry-After": "12" } },
        now,
      ),
    ).toEqual({ upstream_status: 429, retry_after_seconds: 12 });
    expect(
      buildProviderErrorDetails(
        {
          message: "retries exhausted",
          lastError: {
            statusCode: 429,
            responseHeaders: { "retry-after": "Thu, 03 Dec 2026 10:01:00 GMT" },
          },
        },
        now,
      ),
    ).toEqual({ upstream_status: 429, retry_after_seconds: 60 });
  });

  it("moves a usage limit to the fallback only across providers", () => {
    const quota = { statusCode: 400, message: "You have reached your specified API usage limits." };
    expect(shouldFallBack(quota, "anthropic", "openai")).toBe(true);
    expect(shouldFallBack(quota, "anthropic", "anthropic")).toBe(false);
  });

  it("keeps a transient refusal on the fallback even on the same provider", () => {
    expect(
      shouldFallBack({ statusCode: 529, message: "Overloaded" }, "anthropic", "anthropic"),
    ).toBe(true);
  });

  it("never retries a genuine request error", () => {
    const bad = { statusCode: 400, message: "messages.0.content: field required" };
    expect(shouldFallBack(bad, "anthropic", "openai")).toBe(false);
  });

  it("treats an exhausted context or output limit as one expected kind", () => {
    for (const message of [
      "This model's maximum context length is 128000 tokens",
      "prompt is too long: 210000 tokens > 200000 maximum",
      "max_tokens: 64001 > 64000, which is the maximum allowed number of output tokens",
      "Invalid 'max_output_tokens': integer above the output token limit",
    ]) {
      expect(classifyProviderError(providerCallError(400, message))).toBe(
        "context_length_exceeded",
      );
    }
  });

  it("reads the kind a typed provider error already carries", () => {
    const typed = new LlmProviderError("context_length_exceeded", "mock: context too large");
    expect(classifyProviderError(typed)).toBe("context_length_exceeded");
    expect(shouldFallBack(typed, "mock", "mock")).toBe(true);
  });
});

describe("AC-6 strict provider tool schema rejections", () => {
  it.each([
    "Invalid JSON payload received. Unknown name \"const\" at 'tools[0].function_declarations[4].parameters.properties[1].value': Cannot find field.",
    "GenerateContentRequest.tools[0].function_declarations[12].parameters.properties[mode].enum: only allowed for STRING type",
    "Invalid JSON payload received. Proto field is not repeating, cannot start list.",
    'Unknown name "anyOf" at tools.function_declarations',
  ])("recognises %s", (message) => {
    expect(isToolSchemaError(providerCallError(400, message))).toBe(true);
    expect(isToolSchemaError(toLlmProviderError(providerCallError(400, message)))).toBe(true);
  });

  it("does not mistake an unrelated failure for a schema rejection", () => {
    expect(isToolSchemaError(new Error("connect ECONNREFUSED 127.0.0.1:443"))).toBe(false);
    expect(isToolSchemaError(new Error("model overloaded, retry later"))).toBe(false);
  });

  it("a feature the model cannot serve is model_unsupported and moves on to the fallback", () => {
    const refused = new UnsupportedFunctionalityError({
      functionality:
        "function tools with gpt-6.2-astra in the Chat Completions API; use the Responses API instead",
    });
    expect(classifyProviderError(refused)).toBe("model_unsupported");
    expect(isFallbackEligible(refused)).toBe(true);
    expect(shouldFallBack(refused, "openai", "anthropic")).toBe(true);
    expect(toLlmProviderError(refused).kind).toBe("model_unsupported");
  });
});
