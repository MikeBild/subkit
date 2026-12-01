import type { StepResult } from "../types.ts";

export function runParallelStep(): StepResult {
  return {
    status: "succeeded",
    output: null,
    retry_count: 0,
    duration_ms: 0,
  };
}
