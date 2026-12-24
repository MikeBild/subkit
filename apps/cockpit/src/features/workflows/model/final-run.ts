import type { FinalRunChoice, FinalRunPhase } from "@catalog/cards/kinds.ts";
import type { components } from "@cli-core/engine-api/openapi";

export type { FinalRunChoice };
export type FinalRunReceipt = components["schemas"]["WorkflowReviewReceipt"];
export type FinalRunState = FinalRunPhase;

export interface FinalRunOptions {
  environment: "dev" | "prod" | null;
  canTurnOn: boolean;
  canRun: boolean;
  prodBlocks: FinalRunReceipt["environment_blocks"];
}

export function finalRunOptions(receipt: FinalRunReceipt): FinalRunOptions {
  const grant = receipt.suggested_actions.grant;
  return {
    environment: grant?.environment ?? null,
    canTurnOn: grant !== null,
    canRun: grant !== null && receipt.run_input_available,
    prodBlocks: receipt.environment_blocks.filter((block) => block.environment === "prod"),
  };
}

/** The one main click of the card: run once when the reviewed input allows it, otherwise turn on. */
export function finalRunMain(options: FinalRunOptions | null): FinalRunChoice {
  return options?.canRun === false && options.canTurnOn ? "turn_on" : "run";
}

export function finalRunActions(
  receipt: FinalRunReceipt,
  pair: boolean,
): Pick<FinalRunReceipt["actions"], "activate" | "grant" | "schedule"> {
  const suggested = receipt.suggested_actions.grant;
  const grant = suggested ? { ...suggested, valid_until: null, max_runs: null } : null;
  return {
    activate: grant !== null,
    grant,
    schedule: grant && !pair ? receipt.suggested_actions.schedule : null,
  };
}

export function sameEffects(a: FinalRunReceipt, b: FinalRunReceipt): boolean {
  return JSON.stringify(a.effects) === JSON.stringify(b.effects);
}

export type FinalRunOutcome =
  | { kind: "saved" }
  | { kind: "pair" }
  | { kind: "on"; environment: "dev" | "prod" }
  | { kind: "running"; environment: "dev" | "prod"; executionId: string | null }
  | { kind: "run_blocked"; environment: "dev" | "prod" };

export function finalRunOutcome(receipt: FinalRunReceipt): FinalRunOutcome | null {
  const result = receipt.result;
  if (!result) return null;
  if (result.pair_request_id) return { kind: "pair" };
  if (!result.activated) return { kind: "saved" };
  const environment = receipt.actions.grant?.environment ?? receipt.environment ?? "prod";
  const run = result.run;
  if (!run || run.state === "not_requested") return { kind: "on", environment };
  if (run.state === "blocked") return { kind: "run_blocked", environment };
  return { kind: "running", environment, executionId: run.execution_id };
}

export type FinalRunConfirmedBy = { kind: "rule"; name: string } | { kind: "typed" };

export function finalRunConfirmedBy(receipt: FinalRunReceipt): FinalRunConfirmedBy | null {
  const result = receipt.result;
  if (result?.approval_source === "rule" && result.approval_rule)
    return { kind: "rule", name: result.approval_rule.name };
  if (result?.approval_source === "typed") return { kind: "typed" };
  return null;
}
