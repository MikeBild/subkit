import { classifyHttpSideEffect } from "@shared/side-effects.ts";
import type { StepDef } from "../types.ts";
import type { ValidationError } from "./validator.ts";

export const WRITE_RETRY_ON_STATUS_RULE = "retry.write_retry_on_status_ignored";

const IDEMPOTENT_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

type RequestStepDef = Extract<StepDef, { kind: "request" }>;

function plainHttpWrite(step: RequestStepDef): boolean {
  if (step.graphql || step.mcp || step.sql || step.s3 || step.sftp) return false;
  const method = (step.method ?? "GET").toUpperCase();
  if (IDEMPOTENT_METHODS.has(method)) return false;
  return (
    classifyHttpSideEffect({
      override: step.side_effects ?? null,
      method,
      target: step.url ?? step.path ?? null,
      body: step.body,
    }) === "write"
  );
}

export function writeRetryOnStatusWarnings(steps: readonly StepDef[]): ValidationError[] {
  return steps.flatMap((step) =>
    step.kind === "request" && (step.retry_on_status?.length ?? 0) > 0 && plainHttpWrite(step)
      ? [
          {
            path: `steps.${step.id}.retry_on_status`,
            rule_id: WRITE_RETRY_ON_STATUS_RULE,
            message: `step ${step.id} writes (${(step.method ?? "GET").toUpperCase()}), so the engine ignores retry_on_status: a write is sent once and never repeated, so the provider never receives it twice. Remove retry_on_status from this step.`,
          },
        ]
      : [],
  );
}
