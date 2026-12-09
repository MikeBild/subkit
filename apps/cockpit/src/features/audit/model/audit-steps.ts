import type { StepRole } from "@ui/lib/flow-vocabulary";
import type { RunStepRecord, RunStepVocabulary } from "@/features/workflows";

export interface AuditStepLabel {
  readonly key: string;
  readonly label: string;
  readonly role: StepRole;
}

export function auditStepLabels(
  steps: readonly RunStepRecord[],
  vocabulary: Pick<RunStepVocabulary, "nameOf" | "roleOf">,
): AuditStepLabel[] {
  return steps.map((step) => ({
    key: step.step_key,
    label: vocabulary.nameOf(step),
    role: vocabulary.roleOf(step),
  }));
}
