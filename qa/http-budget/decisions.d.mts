export type BudgetCase = {
  id: string;
  status: "passed" | "failed" | "blocked" | "inconclusive";
  expected?: unknown;
  actual?: unknown;
  reason?: string;
  evidence?: string[];
};

export function marquesasWindow(now: Date):
  | { status: "ready" }
  | { status: "blocked"; nextWindow: string };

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
