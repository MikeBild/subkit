import { AI_SELECTION_CHECK_STATES } from "@shared/ai-setup.ts";
import type { Executor } from "../db/index.ts";
import { checkAndDecrement } from "./accounting/budget.ts";
import { readAiConnectionForRuntime } from "./persistence/connections.ts";
import type { AiConnectionCheckCode } from "./runtime/connection-check.ts";
import {
  type AiConnectionCheckDetails,
  checkConnectionModelWithSuggestion,
} from "./runtime/connection-model.ts";

export { AI_SELECTION_CHECK_STATES };

export interface AiSelectionCheck {
  status: (typeof AI_SELECTION_CHECK_STATES)[number];
  connection_id: string | null;
  model: string | null;
  code?: AiConnectionCheckCode;
  reason?: string;
  suggested_model?: string;
  suggested_model_terms_url?: string;
  checked_at: string | null;
}

interface Target {
  connection_id: string;
  model: string;
}

export type SelectionCheckOutcome =
  | { status: "passed" }
  | ({ status: "failed" } & AiConnectionCheckDetails)
  | { status: "pending"; settled: Promise<SelectionCheckOutcome> }
  | { status: "missing_connection" | "policy_refused" };

const SELECTION_WAIT_MS = 20_000;
const DEFAULT_TIMING = { waitMs: SELECTION_WAIT_MS, capMs: 3 * SELECTION_WAIT_MS };
let timing = DEFAULT_TIMING;
const results = new Map<string, AiSelectionCheck>();
const running = new Set<Promise<unknown>>();

export function setSelectionCheckTimingForTests(
  next: { waitMs: number; capMs: number } | null,
): void {
  timing = next ?? DEFAULT_TIMING;
}

export async function settleSelectionChecksForTests(): Promise<void> {
  while (running.size) await Promise.allSettled([...running]);
}

function sameTarget(check: AiSelectionCheck | undefined, target: Target): boolean {
  return check?.connection_id === target.connection_id && check.model === target.model;
}

function settledCheck(target: Target, outcome: SelectionCheckOutcome): AiSelectionCheck {
  const base = { ...target, checked_at: new Date().toISOString() };
  if (outcome.status !== "failed") return { ...base, status: "passed" };
  const { status: _status, ...failure } = outcome;
  return { ...base, status: "failed", ...failure };
}

async function runSelectionCheck(
  db: Executor,
  tenantId: string,
  connection: NonNullable<Awaited<ReturnType<typeof readAiConnectionForRuntime>>>,
  target: Target,
): Promise<SelectionCheckOutcome> {
  try {
    const check = await checkConnectionModelWithSuggestion(
      db,
      tenantId,
      connection,
      target.model,
      timing.capMs,
    );
    if (check.ok) return { status: "passed" };
    const { ok: _ok, ...failure } = check;
    return { status: "failed", ...failure };
  } catch {
    return {
      status: "failed",
      code: "ai_connection_model_refused",
      reason: "The check could not finish.",
    };
  }
}

export async function checkSelectedModel(
  db: Executor,
  tenantId: string,
  target: Target,
): Promise<SelectionCheckOutcome> {
  const connection = await readAiConnectionForRuntime(db, tenantId, target.connection_id);
  if (!connection) return { status: "missing_connection" };
  if (connection.policyRefusal) return { status: "policy_refused" };
  if (!(await checkAndDecrement(tenantId, 48, db)).ok)
    return {
      status: "failed",
      code: "ai_connection_model_refused",
      reason: "The workspace AI spend limit has been reached.",
    };
  const run = runSelectionCheck(db, tenantId, connection, target);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timing.waitMs);
  });
  const first = await Promise.race([run, waited]);
  clearTimeout(timer);
  return first ?? { status: "pending", settled: run };
}

export function recordSelectionCheck(
  tenantId: string,
  target: Target,
  outcome: SelectionCheckOutcome,
): AiSelectionCheck {
  if (outcome.status === "pending") {
    const pending: AiSelectionCheck = {
      ...target,
      status: "pending",
      checked_at: null,
    };
    results.set(tenantId, pending);
    let tracked: Promise<void> | undefined;
    tracked = (async () => {
      try {
        const late = await outcome.settled;
        if (sameTarget(results.get(tenantId), target))
          results.set(tenantId, settledCheck(target, late));
      } finally {
        if (tracked) running.delete(tracked);
      }
    })();
    running.add(tracked);
    return pending;
  }
  const settled =
    outcome.status === "passed" || outcome.status === "failed"
      ? settledCheck(target, outcome)
      : { ...target, status: "none" as const, checked_at: null };
  results.set(tenantId, settled);
  return settled;
}

export function readSelectionCheck(tenantId: string, primary: Target | null): AiSelectionCheck {
  const stored = results.get(tenantId);
  if (primary && stored && sameTarget(stored, primary)) return stored;
  return {
    status: "none",
    connection_id: primary?.connection_id ?? null,
    model: primary?.model ?? null,
    checked_at: null,
  };
}
