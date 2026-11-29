export type RunEnvironment = "dev" | "prod";

import type { FormInput } from "@/lib/schema-form";
import { type ApiResponse, apiCall } from "./call";

export type WorkflowRunOutcome = ApiResponse<"/v1/executions", "post">;

export function startWorkflowRun(
  workflowId: string,
  environment: RunEnvironment | null | undefined,
  input: FormInput | undefined,
  approved?: { versionId: string; idempotencyKey: string },
): Promise<WorkflowRunOutcome> {
  return apiCall("post", "/v1/executions", {
    body: {
      source: "saved",
      workflow_id: workflowId,
      ...(input !== undefined ? { input } : {}),
      ...(approved
        ? {
            version_id: approved.versionId,
            hold_writes: false,
            idempotency_key: approved.idempotencyKey,
          }
        : {}),
    },
    ...(environment ? { headers: { "x-subkit-environment": environment } } : {}),
  });
}
