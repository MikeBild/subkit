import { SPEND_LIMIT_REACHED } from "@shared/error-taxonomy.ts";
import type { GenerationAbort, GenerationNeed } from "./runtime/generation-abort.ts";

export class LlmError extends Error {
  readonly code:
    | typeof SPEND_LIMIT_REACHED
    | "llm_context_too_large"
    | "llm_provider_error"
    | "llm_unavailable"
    | "ai_access_missing";
  readonly details: Record<string, unknown> | undefined;

  constructor(code: LlmError["code"], message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "LlmError";
    this.code = code;
    this.details = details;
  }
}

export class LlmSpendLimitReached extends LlmError {
  constructor(
    message = "workspace monthly spend limit reached",
    details?: Record<string, unknown>,
  ) {
    super(SPEND_LIMIT_REACHED, message, details);
    this.name = "LlmSpendLimitReached";
  }
}

export const WORKSPACE_AI_ACCESS_MISSING =
  "This workspace has no AI access yet. Connect a provider under Settings → AI & models.";

export class LlmAccessMissing extends LlmError {
  constructor(message = WORKSPACE_AI_ACCESS_MISSING, details?: Record<string, unknown>) {
    super("ai_access_missing", message, details);
    this.name = "LlmAccessMissing";
  }
}

export class LlmContextTooLarge extends LlmError {
  constructor(
    message = "assembled prompt exceeds model context window",
    details?: Record<string, unknown>,
  ) {
    super("llm_context_too_large", message, details);
    this.name = "LlmContextTooLarge";
  }
}

export class LlmProviderError extends LlmError {
  readonly kind:
    | "rate_limit"
    | "quota_exhausted"
    | "overloaded"
    | "context_length_exceeded"
    | "key_rejected"
    | "model_unsupported"
    | "other";
  constructor(kind: LlmProviderError["kind"], message: string, details?: Record<string, unknown>) {
    super("llm_provider_error", message, details);
    this.name = "LlmProviderError";
    this.kind = kind;
  }
}

export class LlmGenerationAborted extends LlmProviderError {
  readonly reason: string;
  readonly needs: GenerationNeed[];
  constructor(abort: GenerationAbort) {
    super("other", abort.reason, { needs: abort.needs });
    this.name = "LlmGenerationAborted";
    this.reason = abort.reason;
    this.needs = abort.needs;
  }
}

export class LlmOutputTruncated extends LlmProviderError {
  readonly output_tokens: number;
  readonly max_output_tokens: number | null;
  constructor(output_tokens: number, max_output_tokens: number | null) {
    super(
      "other",
      `structured output stopped at the output token limit (${output_tokens} tokens) before it was complete`,
      { finish_reason: "length", output_tokens, max_output_tokens },
    );
    this.name = "LlmOutputTruncated";
    this.output_tokens = output_tokens;
    this.max_output_tokens = max_output_tokens;
  }
}

export class LlmOutputUnreadable extends LlmProviderError {
  readonly finish_reason: string | null;
  constructor(finish_reason: string | null) {
    super("other", "structured output could not be read as JSON", {
      ...(finish_reason ? { finish_reason } : {}),
    });
    this.name = "LlmOutputUnreadable";
    this.finish_reason = finish_reason;
  }
}

export class LlmOutputViolation extends Error {
  readonly violations: ReadonlyArray<{
    kind: string;
    message: string;
    span?: { start: number; end: number };
    details?: Record<string, unknown>;
  }>;
  constructor(violations: LlmOutputViolation["violations"]) {
    const summary = violations.map((v) => v.kind).join(", ");
    super(`llm output guard rejected ${violations.length} violation(s): ${summary}`);
    this.name = "LlmOutputViolation";
    this.violations = violations;
  }
}
