import { describe, expect, test } from "bun:test";
import { translate } from "@/lib/i18n";
import { modelFailureCause, modelFailureText } from "@/lib/model-failure";

const NOW = Date.parse("2026-12-03T10:00:00.000Z");
const en = (key: Parameters<typeof translate>[1], values?: Record<string, string | number>) =>
  translate("en", key, values);

describe("model failure cause", () => {
  test("a rate limit with a retry time names the real waiting time", () => {
    const cause = modelFailureCause(
      "llm_provider_limited",
      "rate_limit",
      "2026-12-03T10:02:30.000Z",
      {
        now: NOW,
      },
    );
    expect(cause).toMatchObject({
      kind: "provider_rate_limited",
      wait: { unit: "minutes", count: 3 },
      next: "modelFailure.next.retryIn",
    });
    if (!cause) throw new Error("missing cause");
    const text = modelFailureText(cause, en, (iso) => iso);
    expect(text.next).toContain(en("modelFailure.wait.minutes", { count: 3 }));
    const seconds = modelFailureCause("llm_provider_limited", null, "2026-12-03T10:00:20.000Z", {
      now: NOW,
    });
    expect(seconds?.wait).toEqual({ unit: "seconds", count: 20 });
  });

  test("a retry time in the past or missing falls back to trying again soon", () => {
    for (const retryAt of ["2026-12-03T09:59:00.000Z", null, "not a date"])
      expect(modelFailureCause("llm_provider_limited", null, retryAt, { now: NOW })).toMatchObject({
        wait: null,
        next: "modelFailure.next.retrySoon",
      });
  });

  test("a provider quota names when it resets", () => {
    const cause = modelFailureCause(
      "llm_provider_quota_exhausted",
      null,
      "2026-12-03T15:00:00.000Z",
      { now: NOW },
    );
    expect(cause).toMatchObject({
      kind: "provider_quota_exhausted",
      retryAt: "2026-12-03T15:00:00.000Z",
      sentence: "chat.cause.provider_quota_exhaustedUntil",
      wait: { unit: "hours", count: 5 },
    });
    expect(
      modelFailureCause("llm_provider_quota_exhausted", null, null, { now: NOW }),
    ).toMatchObject({
      sentence: "chat.cause.provider_quota_exhausted",
      next: "modelFailure.next.quota",
    });
  });

  test("each model failure code maps to one cause and one next step", () => {
    expect(modelFailureCause("llm_provider_unavailable", "overloaded")?.kind).toBe(
      "provider_overloaded",
    );
    expect(modelFailureCause("llm_provider_unavailable", "other")?.kind).toBe(
      "provider_unreachable",
    );
    expect(modelFailureCause("llm_provider_unavailable", "model_unsupported")).toMatchObject({
      kind: "model_unsupported",
      sentence: "chat.cause.model_unsupported",
      next: "modelFailure.next.otherModel",
    });
    expect(modelFailureCause("llm_provider_unavailable", "request_refused")).toMatchObject({
      kind: "provider_refused",
      sentence: "chat.cause.provider_refused",
      next: "modelFailure.next.otherModel",
    });
    expect(modelFailureCause("llm_spend_limit_reached")).toMatchObject({
      kind: "spend_limit_reached",
      next: "modelFailure.next.spendLimit",
    });
    expect(modelFailureCause("llm_key_rejected")?.next).toBe("modelFailure.next.replaceKey");
    expect(modelFailureCause("ai_access_missing")?.next).toBe("modelFailure.next.connectProvider");
    expect(modelFailureCause("llm_context_too_large")?.next).toBe(
      "modelFailure.next.newConversation",
    );
  });

  test("a timeout names the budget it ran out of when it is known", () => {
    expect(modelFailureCause("llm_timeout", null, null, { timeout_ms: 120_000 })).toMatchObject({
      kind: "provider_timeout",
      timeoutSeconds: 120,
      sentence: "chat.cause.provider_timeout",
    });
    expect(modelFailureCause("llm_timeout")).toMatchObject({
      timeoutSeconds: null,
      sentence: "chat.cause.provider_timeoutUnknown",
    });
  });

  test("a model that went silent mid-answer names the silence, not a timeout", () => {
    expect(
      modelFailureCause("llm_timeout", null, null, { timeout_ms: 180_000, phase: "chunk" }),
    ).toMatchObject({
      kind: "provider_timeout",
      timeoutSeconds: 180,
      sentence: "chat.cause.provider_stalled",
      next: "modelFailure.next.retrySoon",
    });
    expect(
      modelFailureCause("llm_timeout", null, null, { timeout_ms: 120_000, phase: "first_chunk" })
        ?.sentence,
    ).toBe("chat.cause.provider_timeout");
  });

  test("other failures are not model failures", () => {
    expect(modelFailureCause("internal")).toBeNull();
    expect(modelFailureCause("llm_quota_exhausted")).toBeNull();
    expect(modelFailureCause(null)).toBeNull();
  });
});
