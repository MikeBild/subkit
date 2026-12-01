import { getConfig } from "../../config/loader.ts";
import { isLlmProviderHost, type LlmCallUsage } from "../core/provider-call.ts";

export type { LlmCallUsage };

export class LlmBudgetExceededError extends Error {
  readonly code = "llm_budget_exceeded";
  readonly running_total: number;
  readonly estimated_call_tokens: number;
  readonly cap: number;

  constructor(params: { running_total: number; estimated_call_tokens: number; cap: number }) {
    super(
      `per-run LLM token cap exceeded: running ${params.running_total} + estimated ${params.estimated_call_tokens} > cap ${params.cap}`,
    );
    this.name = "LlmBudgetExceededError";
    this.running_total = params.running_total;
    this.estimated_call_tokens = params.estimated_call_tokens;
    this.cap = params.cap;
  }
}

export class RunLlmBudget {
  private running: number;
  constructor(
    readonly cap: number | null,
    initial_total_tokens = 0,
  ) {
    this.running = Math.max(0, initial_total_tokens);
  }

  get total(): number {
    return this.running;
  }

  checkPreCall(estimated_call_tokens: number): void {
    if (this.cap == null) return;
    if (this.running + estimated_call_tokens > this.cap) {
      throw new LlmBudgetExceededError({
        running_total: this.running,
        estimated_call_tokens,
        cap: this.cap,
      });
    }
  }

  account(usage: Omit<LlmCallUsage, "cache_reported">): void {
    this.running += Math.max(0, usage.total_tokens);
  }
}

export function isLlmProviderUrl(url: URL): boolean {
  let extra: readonly string[] = [];
  try {
    extra = getConfig().egress.provider_hosts_extra ?? [];
  } catch {}
  return isLlmProviderHost(url.hostname, extra);
}
