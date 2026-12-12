import type { components } from "@cli-core/engine-api/openapi";
import type { TranslationKey } from "@/lib/i18n";

type Workflow = Pick<
  components["schemas"]["Workflow"],
  "lifecycle" | "current_version_id" | "operating_status"
>;

export function savedWorkflowBadgeKey(workflow: Workflow | null | undefined): TranslationKey {
  if (!workflow?.current_version_id) return "chat.resume.stage.workflowSaved";
  if (workflow.operating_status === "disabled") return "status.disabled";
  return workflow.lifecycle === "active" ? "status.enabled" : "chat.resume.stage.workflowSaved";
}
