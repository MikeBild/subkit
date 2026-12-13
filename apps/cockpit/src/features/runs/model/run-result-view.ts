import type { StepRole } from "@ui/lib/flow-vocabulary";
import { LOCALE_TAGS, type Locale, type TranslationKey } from "@/lib/i18n";

export interface StepSummaryLike {
  readonly status: string;
  readonly held?: boolean | null | undefined;
  readonly error?: unknown;
}

function skippedBehindHeld(step: StepSummaryLike): boolean {
  const code = (step.error as { code?: unknown } | null | undefined)?.code;
  return step.status === "skipped" && code === "skipped_dependency_held";
}

const DONE = new Set(["succeeded", "completed", "skipped"]);
const FAILED = new Set(["failed", "timed_out", "error"]);

export interface SummaryText {
  readonly key: TranslationKey;
  readonly values: Record<string, number>;
}

export function stepsSummary(
  steps: readonly StepSummaryLike[],
  planned?: number | null,
): SummaryText | null {
  if (steps.length === 0) return null;
  const count = Math.max(steps.length, planned ?? 0);
  const failed = steps.filter((step) => FAILED.has(step.status)).length;
  if (failed > 0) return { key: "runs.flow.failed", values: { failed, count } };
  const done = steps.filter(
    (step) => DONE.has(step.status) && step.held !== true && !skippedBehindHeld(step),
  ).length;
  if (done === count)
    return {
      key: count === 1 ? "runs.flow.allDone.one" : "runs.flow.allDone.other",
      values: { count },
    };
  return { key: "runs.flow.progress", values: { done, count } };
}

export function stepsOpenByDefault(steps: readonly StepSummaryLike[]): boolean {
  return steps.some(
    (step) => FAILED.has(step.status) || step.held === true || !DONE.has(step.status),
  );
}

export type StepEnd =
  | { readonly kind: "duration"; readonly ms: number }
  | { readonly kind: "word"; readonly key: TranslationKey; readonly tone: "error" | "muted" };

export function stepEnd(step: {
  readonly status: string;
  readonly held?: boolean | null | undefined;
  readonly duration_ms: number | null;
}): StepEnd | null {
  if (FAILED.has(step.status)) return { kind: "word", key: "runs.flow.failedStep", tone: "error" };
  if (step.held === true) return { kind: "word", key: "runs.flow.held", tone: "muted" };
  if (step.status === "skipped") return { kind: "word", key: "runs.flow.skipped", tone: "muted" };
  return step.duration_ms === null ? null : { kind: "duration", ms: step.duration_ms };
}

export function runStepRole(
  definitionRole: StepRole | null,
  effect: "read" | "write" | null,
  ai: boolean,
): StepRole {
  if (ai) return "agent";
  if (effect) return effect;
  return definitionRole ?? "compute";
}

export const ROLE_KEYS: Readonly<Record<StepRole, TranslationKey>> = {
  trigger: "runs.role.trigger",
  read: "runs.role.read",
  write: "runs.role.write",
  compute: "runs.role.compute",
  agent: "runs.role.agent",
};

function formatIn(
  locale: Locale,
  iso: string,
  timeZone: string,
  style: Pick<Intl.DateTimeFormatOptions, "dateStyle" | "timeStyle">,
): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(LOCALE_TAGS[locale], { ...style, timeZone }).format(at);
  } catch {
    return new Intl.DateTimeFormat(LOCALE_TAGS[locale], style).format(at);
  }
}

export function fullTimestamp(locale: Locale, iso: string, timeZone: string): string {
  return formatIn(locale, iso, timeZone, { dateStyle: "full", timeStyle: "full" });
}

export function runStartedText(locale: Locale, iso: string, timeZone: string): string {
  return formatIn(locale, iso, timeZone, { dateStyle: "medium", timeStyle: "short" });
}

export function environmentLabelKey(environment: unknown): TranslationKey | null {
  if (environment === "prod") return "authority.production";
  if (environment === "dev") return "authority.development";
  return null;
}
