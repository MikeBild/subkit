import type { DecisionFailure } from "./decision-failure";

export interface TaskRunGlance {
  readonly id: string;
  readonly state: string;
  readonly waiting_reason?: string | null;
  readonly conversation_id?: string | null;
  readonly deadline_at?: string | null;
}

const ANSWERABLE = new Set(["question", "approval"]);

export function answerableRun(
  run: TaskRunGlance | null | undefined,
): (TaskRunGlance & { conversation_id: string }) | null {
  if (run?.state !== "waiting" || !run.conversation_id) return null;
  return ANSWERABLE.has(run.waiting_reason ?? "question")
    ? { ...run, conversation_id: run.conversation_id }
    : null;
}

export function answerUntil(input: {
  expiresAt: string | null;
  deadlineAt?: string | null | undefined;
  nextStartAt?: string | null | undefined;
}): string | null {
  const expires = input.expiresAt ? Date.parse(input.expiresAt) : Number.NaN;
  const next = input.nextStartAt ? Date.parse(input.nextStartAt) : Number.NaN;
  const deadline = input.deadlineAt ? Date.parse(input.deadlineAt) : Number.NaN;
  const ends = Number.isFinite(next)
    ? Number.isFinite(deadline)
      ? Math.max(next, deadline)
      : next
    : Number.NaN;
  const known = [expires, ends].filter(Number.isFinite);
  return known.length === 0 ? null : new Date(Math.min(...known)).toISOString();
}

const SETTLED_ELSEWHERE = new Set([
  "card_already_answered",
  "card_superseded",
  "card_expired",
  "card_cancelled",
]);

export type AnswerProblem = "closed" | DecisionFailure;

export function answerProblem(
  error: unknown,
  failure: (error: unknown) => DecisionFailure,
): AnswerProblem {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && SETTLED_ELSEWHERE.has(code) ? "closed" : failure(error);
}
