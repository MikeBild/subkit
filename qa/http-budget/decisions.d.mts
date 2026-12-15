export type BudgetCase = {
  id: string;
  status: "passed" | "failed" | "blocked" | "inconclusive";
  expected?: unknown;
  actual?: unknown;
  reason?: string;
  evidence?: string[];
};

export function marquesasWindow(
  now: Date,
): { status: "ready" } | { status: "blocked"; nextWindow: string };

export function budgetReceipt(
  ids: readonly string[],
  observation: { journeys?: BudgetCase[]; missing?: unknown[] } | null | undefined,
): { cases: BudgetCase[] };

export function retryAfterMatches(
  header: string | null,
  resetsAt: string,
  before: number,
  after: number,
): boolean;

export type RequestEffects = {
  usage: number;
  receiver: number;
  history: { id: string; status: string }[];
};
export function requestEffectsMatch(
  before: RequestEffects,
  after: RequestEffects,
  executionId: string | null,
): boolean;

export function budgetMatches(budget: { used: number; limit: number }, used: number): boolean;
export function failedHistoryMatches(
  history: { id: string; status: string }[],
  ids: string[],
): boolean;

export function exhaustedBudgetUnchanged(
  before: { used: number; limit: number; raw: unknown },
  after: { used: number; limit: number; raw: unknown },
): boolean;

export function failedRefusalHistoryMatches(
  before: { id: string; status: string }[],
  after: { id: string; status: string }[],
  ids: string[],
): boolean;
