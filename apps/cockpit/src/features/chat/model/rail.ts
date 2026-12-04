import type { StatusState } from "@ui/lib/status-vocabulary";
import type { StepState } from "@ui/organisms/step-graph";
import type { Translate } from "@/lib/i18n";
import { type ActivityLine, currentStep, type TurnActivity } from "./activity";
import { type ActivityNames, activitySentence, stepName } from "./activity-labels";

export interface ChatRailStep {
  label: string;
  state: StepState;
}

export interface ChatRail {
  state: StatusState;
  steps: ChatRailStep[];
  label: string;
}

/**
 * The rail of a running chat turn: context, one marker per tool step (named after its
 * Connector), the model while it thinks, then the answer. One state from the shared
 * vocabulary: preparing until the first event, a service wait while the model retries or
 * falls back, running otherwise.
 */
export function turnRail(
  t: Translate,
  activity: TurnActivity,
  line: ActivityLine,
  names: ActivityNames,
): ChatRail {
  const open = currentStep(activity);
  const tools: ChatRailStep[] = activity.steps.map((step) => ({
    label: stepName(t, step, names),
    state: step.ok === false ? "failed" : step.endedAt === null ? "active" : "done",
  }));
  const preparing = line.now.kind === "preparing";
  const thinking = line.now.kind === "model" || line.now.kind === "review";
  const steps: ChatRailStep[] = [
    { label: t("status.phase.context"), state: preparing ? "active" : "done" },
    ...tools,
    ...(thinking ? [{ label: t("status.phase.thinking"), state: "active" as const }] : []),
    {
      label: t("status.phase.writing"),
      state: line.now.kind === "writing" ? "active" : "pending",
    },
  ];
  const stepNumber = open ? activity.steps.indexOf(open) + 1 : activity.steps.length;
  const state: StatusState = preparing
    ? "preparing"
    : line.retry || line.fallback
      ? "service"
      : "running";
  return { state, steps, label: activitySentence(t, line, names, stepNumber) };
}
