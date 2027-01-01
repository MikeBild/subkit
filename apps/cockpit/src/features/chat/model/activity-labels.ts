import type { Translate } from "@/lib/i18n";
import { toolLabel } from "@/lib/tool-presentation";
import type { ActivityLine, ActivityStep } from "./activity";
import { backgroundLabel } from "./labels";

export interface ActivityNames {
  connectorName: (id: string) => string | null;
  workflowName: (slug: string) => string | null;
}

function stepLabel(t: Translate, step: ActivityStep): string {
  const output = step.ok === false ? { ok: false, error_code: step.errorCode } : undefined;
  return backgroundLabel(t, step.tool, true, output);
}

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function stepSentence(t: Translate, step: ActivityStep, names: ActivityNames): string {
  const label = toolLabel(step.tool);
  if (label.kind === "workflow")
    return t("chat.activity.step.workflow", {
      name: names.workflowName(label.slug) ?? label.slug,
    });
  const connector = step.connectorId ? names.connectorName(step.connectorId) : null;
  if (connector) {
    const writes = step.method !== null && WRITE_METHODS.has(step.method);
    if (step.resource)
      return t(writes ? "chat.activity.step.writesResource" : "chat.activity.step.readsResource", {
        resource: step.resource,
        connector,
      });
    return t(writes ? "chat.activity.step.writes" : "chat.activity.step.reads", { connector });
  }
  return stepLabel(t, step);
}

export function stepName(t: Translate, step: ActivityStep, names: ActivityNames): string {
  const label = toolLabel(step.tool);
  if (label.kind === "workflow") return names.workflowName(label.slug) ?? label.slug;
  const connector = step.connectorId ? names.connectorName(step.connectorId) : null;
  return connector ?? stepLabel(t, step);
}

export function activitySentence(
  t: Translate,
  line: ActivityLine,
  names: ActivityNames,
  stepNumber = 1,
): string {
  const head =
    line.now.kind === "preparing"
      ? t("status.phase.context")
      : line.now.kind === "tool"
        ? t("status.phase.stepOpen", {
            step: String(stepNumber),
            name: stepName(t, line.now.step, names),
          })
        : line.now.kind === "writing"
          ? t("status.phase.writing")
          : line.now.kind === "review"
            ? t("status.phase.review")
            : line.fallback
              ? t("status.phase.fallback")
              : t("status.phase.thinking");
  if (!line.retry || line.fallback) return head;
  return t("status.phase.retry", {
    phase: head,
    attempt: String(line.retry.attempt),
    of: String(line.retry.of),
  });
}

export function stepOutcomeKey(
  step: ActivityStep,
): "chat.activity.history.ok" | "chat.activity.history.failed" | "chat.activity.history.running" {
  if (step.endedAt === null) return "chat.activity.history.running";
  return step.ok === false ? "chat.activity.history.failed" : "chat.activity.history.ok";
}
