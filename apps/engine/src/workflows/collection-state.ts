import type { WorkflowCollectionState } from "@shared/collection-states.ts";
import type { WorkflowOperatingStatus } from "@shared/workflow-operating-status.ts";
import type { EffectiveTrigger } from "../scheduler/index.ts";

export {
  WORKFLOW_COLLECTION_STATES,
  WORKFLOW_STATE_DESCRIPTION,
  type WorkflowCollectionState,
} from "@shared/collection-states.ts";

const BY_OPERATING_STATUS: Readonly<
  Record<WorkflowOperatingStatus, WorkflowCollectionState | "trigger">
> = {
  active: "trigger",
  waiting_approval: "needs",
  waiting_connector: "needs",
  failing: "needs",
  repair_required: "needs",
  unapproved: "needs",
  stopped: "off",
  disabled: "off",
  unknown: "off",
};

export function workflowCollectionState(
  status: WorkflowOperatingStatus,
  trigger: Pick<EffectiveTrigger, "kind" | "state">,
): WorkflowCollectionState {
  const mapped = BY_OPERATING_STATUS[status];
  if (mapped !== "trigger") return mapped;
  return trigger.kind !== "request" && trigger.state === "active" ? "on" : "off";
}
