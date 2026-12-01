import type { Executor } from "../db/index.ts";
import { claimHostedWorkspaceFirstAssistantResult } from "../identity/index.ts";
import { logger } from "../logging/index.ts";
import { boundedLabel, CONVERSATION_SURFACE_LABELS } from "./metric-label-allowlists.ts";
import { getMetrics, METRIC_NAMES } from "./metrics.ts";

export function recordHostedWorkspaceFirstAssistantResult(
  db: Executor,
  tenantId: string,
  surface: string | null,
): void {
  void (async () => {
    if (!(await claimHostedWorkspaceFirstAssistantResult(db, tenantId))) return;
    getMetrics().inc(METRIC_NAMES.HOSTED_WORKSPACE_FIRST_ASSISTANT_RESULTS_TOTAL, {
      surface: boundedLabel(CONVERSATION_SURFACE_LABELS, surface ?? ""),
    });
  })().catch((error) => {
    logger.warn({
      module: "observability",
      action: "hosted_activation_metric_failed",
      msg: "hosted activation metric claim failed; chat result remains persisted",
      error: error instanceof Error ? error.message : String(error),
    });
  });
}
