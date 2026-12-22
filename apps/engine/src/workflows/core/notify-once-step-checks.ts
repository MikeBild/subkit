import { suggestClosest } from "../levenshtein.ts";
import type { StepDef } from "../types.ts";
import { transformInputHead } from "./transform-input-checks.ts";
import type { ValidationError } from "./validator.ts";

type NotifyOnceStep = Extract<StepDef, { kind: "notify_once" }>;

export const NOTIFY_ONCE_STATE_PREFIX = "$notify_once:";

function unknownStep(head: string, candidates: string[]): string {
  const near = suggestClosest(head, candidates, 3);
  return `unknown step "${head}"${near.length > 0 ? ` — did you mean: ${near.join(", ")}` : ""}`;
}

export function notifyOnceStepValidationErrors(
  step: NotifyOnceStep,
  steps: readonly StepDef[],
  stepOrder: ReadonlyMap<string, number>,
  allowForwardRefs: boolean,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const own = stepOrder.get(step.id) ?? Number.POSITIVE_INFINITY;
  const others = [...stepOrder.keys()].filter((id) => id !== step.id);
  if (step.for_each !== undefined) {
    errors.push({
      path: `steps.${step.id}.for_each`,
      message:
        "a notify_once step filters the whole list at once; remove for_each and point items_from at the list.",
    });
  }
  const head = transformInputHead(step.items_from);
  const source = stepOrder.get(head);
  if (head === step.id || head.startsWith("$") || (source !== undefined && source >= own)) {
    errors.push({
      path: `steps.${step.id}.items_from`,
      message: `\`${step.items_from}\` must name an earlier step's list, such as \`score.data\`.`,
    });
  } else if (source === undefined && !allowForwardRefs) {
    errors.push({
      path: `steps.${step.id}.items_from`,
      message: `\`${step.items_from}\` references ${unknownStep(head, others)}. Point items_from at an earlier step's list.`,
    });
  }
  const target = stepOrder.get(step.commit_after);
  const commitPath = `steps.${step.id}.commit_after`;
  if (target === undefined) {
    if (!allowForwardRefs) {
      errors.push({
        path: commitPath,
        message: `commit_after references ${unknownStep(step.commit_after, others)}. Name the later step that sends the new items.`,
      });
    }
    return errors;
  }
  if (target <= own) {
    errors.push({
      path: commitPath,
      message: `commit_after must name the step that sends the new items, after this step; "${step.commit_after}" comes before it.`,
    });
    return errors;
  }
  const sender = steps[target];
  if (sender?.kind === "notify_once") {
    errors.push({
      path: commitPath,
      message: `commit_after names notify_once step "${step.commit_after}"; name the step that sends the items.`,
    });
  } else if (sender?.for_each !== undefined) {
    errors.push({
      path: commitPath,
      message: `commit_after step "${step.commit_after}" uses for_each, so one failed send could not be told apart; send all new items in one step, or record per item with one notify_once per send.`,
    });
  }
  return errors;
}

export function reservedStateKeyErrors(step: StepDef): ValidationError[] {
  if (step.kind !== "request") return [];
  const errors: ValidationError[] = [];
  for (const [field, block] of [
    ["state_read", step.state_read],
    ["state_write", step.state_write],
  ] as const) {
    if (block?.key.startsWith(NOTIFY_ONCE_STATE_PREFIX)) {
      errors.push({
        path: `steps.${step.id}.${field}.key`,
        message: `state keys starting with \`${NOTIFY_ONCE_STATE_PREFIX}\` are reserved for notify_once; choose another key.`,
      });
    }
  }
  return errors;
}
