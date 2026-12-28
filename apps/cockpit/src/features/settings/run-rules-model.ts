import type { components } from "@cli-core/engine-api/openapi";

export type RunRule = components["schemas"]["RunRule"];
export type AskAgainReason = RunRule["reasons"][number];

export const TARGETS_SHOWN = 3;

export function visibleTargets(
  targets: readonly string[],
  open: boolean,
  limit = TARGETS_SHOWN,
): { shown: string[]; more: number } {
  if (open || targets.length <= limit) return { shown: [...targets], more: 0 };
  return { shown: targets.slice(0, limit), more: targets.length - limit };
}

export function runRuleMatches(run: Pick<RunRule, "workflow_name">, search: string): boolean {
  const term = search.trim().toLowerCase();
  return !term || run.workflow_name.toLowerCase().includes(term);
}
