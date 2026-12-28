import type { ResolvedPrincipal } from "../../../../auth/index.ts";
import type { Db, Executor } from "../../../../db/client.ts";
import {
  findVisibleExecutionRow,
  HELD_PREVIEW_WARNING_CODE,
  workflowApprovalDecision,
} from "../../../../execution/index.ts";
import { type RunCoverageSubject, readRunCoverage } from "../../../../execution/run-coverage.ts";
import { logger } from "../../../../logging/index.ts";
import type { ConfirmationReason, ToolPolicies } from "../../../../tools/types.ts";
import { workflowExecutionEnvironment } from "../../../../workflows/execution-environment.ts";
import { runRuleIdFor } from "../../../../workflows/index.ts";
import { resolveWorkflowByIdOrSlug } from "../../../../workflows/lookup.ts";
import { runConfirmationReason, type WorkspaceRuleCover } from "../../../confirmation.ts";
import { WORKFLOW_TOOL_PREFIX } from "../../authoring-palette.ts";
import type { ToolContext, ToolResult } from "../../index.ts";
import { taskRunMarkerOf } from "../task-run-guard.ts";

export type RunTargetRef =
  | { kind: "matched"; id: string }
  | { kind: "unmatched" }
  | { kind: "absent" };

export async function runWorkflowTargetRef(
  ctx: Pick<ToolContext, "db" | "tenant_id" | "getDraft">,
  workflow: string | undefined,
): Promise<RunTargetRef> {
  if (workflow) {
    const resolved = await resolveWorkflowByIdOrSlug(ctx.db, ctx.tenant_id, workflow);
    return resolved ? { kind: "matched", id: resolved.id } : { kind: "unmatched" };
  }
  const target = ctx.getDraft().summary?.active_target ?? null;
  return target?.kind === "workflow" && target.lifecycle_state === "persisted" && target.id
    ? { kind: "matched", id: target.id }
    : { kind: "absent" };
}

export async function runHandsOverToFinalCard(
  ctx: Pick<ToolContext, "db" | "tenant_id" | "getDraft">,
  tool: string,
  args: Record<string, unknown>,
): Promise<boolean> {
  if (tool !== "run_workflow" || args.preserve_draft === true) return false;
  const ref = typeof args.workflow === "string" && args.workflow ? args.workflow : undefined;
  const target = await runWorkflowTargetRef(ctx, ref);
  if (target.kind !== "matched") return false;
  const workflow = await resolveWorkflowByIdOrSlug(ctx.db, ctx.tenant_id, target.id);
  return workflow !== null && workflow.current_version_id === null;
}

export type GateCoverage =
  | { covered: true; authority_id: string; environment: "dev" | "prod" }
  | { covered: false };

const GATE_UNCOVERED: GateCoverage = { covered: false };

let reader: typeof readRunCoverage = readRunCoverage;

export function __setRunCoverageReaderForTests(next: typeof readRunCoverage | null): void {
  reader = next ?? readRunCoverage;
}

export function workflowConfirmOverride(overrides: ToolPolicies, slug: string): boolean {
  return overrides[`${WORKFLOW_TOOL_PREFIX}${slug}`] === "confirm_before_execution";
}

export async function loadRunCoverage(
  db: Executor,
  askBeforeWriting: boolean,
  subject: () => RunCoverageSubject | null | Promise<RunCoverageSubject | null>,
): Promise<GateCoverage> {
  if (!askBeforeWriting) return GATE_UNCOVERED;
  try {
    const resolved = await subject();
    if (!resolved) return GATE_UNCOVERED;
    const coverage = await reader(db, resolved);
    return coverage.covered
      ? { ...coverage, environment: resolved.execution_environment }
      : GATE_UNCOVERED;
  } catch (error) {
    logger.warn({
      module: "conversation_tool",
      action: "run_coverage.unresolved",
      msg: "could not establish whether an execution authority covers the run; the question stays",
      error: error instanceof Error ? error.message : String(error),
    });
    return GATE_UNCOVERED;
  }
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function confirmsSomeWorkflow(overrides: ToolPolicies): boolean {
  return Object.entries(overrides).some(
    ([name, mode]) => name.startsWith(WORKFLOW_TOOL_PREFIX) && mode === "confirm_before_execution",
  );
}

export function runWorkflowToolCoverage(
  ctx: Pick<ToolContext, "db" | "tenant_id" | "getDraft">,
  askBeforeWriting: boolean,
  args: Record<string, unknown>,
  overrides: ToolPolicies,
): Promise<GateCoverage> {
  return loadRunCoverage(ctx.db, askBeforeWriting, async () => {
    const requested =
      args.environment === "dev" || args.environment === "prod" ? args.environment : null;
    if (args.environment !== undefined && requested === null) return null;
    const target = await runWorkflowTargetRef(ctx, nonEmptyString(args.workflow));
    if (target.kind !== "matched") return null;
    if (confirmsSomeWorkflow(overrides)) {
      const workflow = await resolveWorkflowByIdOrSlug(ctx.db, ctx.tenant_id, target.id);
      if (!workflow || workflowConfirmOverride(overrides, workflow.slug)) return null;
    }
    const expected = nonEmptyString(args.expected_workflow_version_id);
    return {
      tenant_id: ctx.tenant_id,
      workflow_id: target.id,
      workflow_version_id: expected,
      expected_workflow_version_id: expected,
      execution_environment:
        requested ?? (await workflowExecutionEnvironment(ctx.db, ctx.tenant_id, target.id)),
      hold_writes: args.execute_writes !== undefined && args.execute_writes !== true,
    };
  });
}

export async function directRunAuthorityCovered(
  ctx: Pick<ToolContext, "db" | "tenant_id" | "getDraft">,
  tool: string,
  args: Record<string, unknown>,
  askBeforeWriting: boolean,
): Promise<boolean> {
  if (tool !== "run_workflow") return false;
  const coverage = await runWorkflowToolCoverage(ctx, askBeforeWriting, args, {});
  return coverage.covered;
}

async function runTarget(
  ctx: Pick<ToolContext, "db" | "tenant_id"> & Partial<Pick<ToolContext, "getDraft">>,
  ref: string | undefined,
): Promise<RunTargetRef> {
  if (ctx.getDraft)
    return runWorkflowTargetRef(
      { db: ctx.db, tenant_id: ctx.tenant_id, getDraft: ctx.getDraft },
      ref,
    );
  if (!ref) return { kind: "absent" };
  const found = await resolveWorkflowByIdOrSlug(ctx.db, ctx.tenant_id, ref);
  return found ? { kind: "matched", id: found.id } : { kind: "unmatched" };
}

export async function heldRunReason(
  db: Executor,
  tenant_id: string,
  workflow_id: string,
  environment: "dev" | "prod",
): Promise<ConfirmationReason> {
  try {
    return runConfirmationReason(await runRuleIdFor(db, tenant_id, workflow_id, environment));
  } catch (error) {
    logger.warn({
      module: "conversation_tool",
      action: "run_rule.unresolved",
      msg: "could not find the approval of a held workflow run; its confirmation names the workflow",
      tenant_id,
      workflow_id,
      error: error instanceof Error ? error.message : String(error),
    });
    return runConfirmationReason(workflow_id);
  }
}

export async function runWorkflowRuleId(
  ctx: Pick<ToolContext, "db" | "tenant_id"> & Partial<Pick<ToolContext, "getDraft">>,
  tool: string,
  args: Record<string, unknown>,
): Promise<string | undefined> {
  if (tool !== "run_workflow") return undefined;
  try {
    const ref = nonEmptyString(args.workflow);
    const target = await runTarget(ctx, ref);
    if (target.kind !== "matched") return undefined;
    const environment =
      args.environment === "dev" || args.environment === "prod"
        ? args.environment
        : await workflowExecutionEnvironment(ctx.db, ctx.tenant_id, target.id);
    return await runRuleIdFor(ctx.db, ctx.tenant_id, target.id, environment);
  } catch (error) {
    logger.warn({
      module: "conversation_tool",
      action: "run_rule.unresolved",
      msg: "could not name the Run row of a workflow run; the confirmation keeps its guard reason",
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
}

export interface RuleCoverSubject {
  readonly tenant_id: string;
  readonly workflow_id: string;
  readonly workflow_version_id?: string | undefined;
  readonly execution_environment: "dev" | "prod";
}

export async function loadRuleCover(
  db: Executor,
  subject: () => RuleCoverSubject | null | Promise<RuleCoverSubject | null>,
): Promise<WorkspaceRuleCover | null> {
  try {
    const resolved = await subject();
    if (!resolved) return null;
    const decision = await workflowApprovalDecision(db, resolved);
    return decision.reason === "rule" && decision.rule_ids && decision.revision !== undefined
      ? {
          rule_ids: decision.rule_ids,
          revision: decision.revision,
          workflow_id: resolved.workflow_id,
        }
      : null;
  } catch (error) {
    logger.warn({
      module: "conversation_tool",
      action: "rule_cover.unresolved",
      msg: "could not establish whether a workspace approval rule covers the run; the question stays",
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export async function ruleCoverSubjectForCall(
  ctx: Pick<ToolContext, "db" | "tenant_id" | "getDraft">,
  tool: string,
  args: Record<string, unknown>,
  overrides: ToolPolicies,
  principal: ResolvedPrincipal | null,
): Promise<RuleCoverSubject | null> {
  if (principal?.kind !== "user") return null;
  if (tool === "rerun_execution") {
    const id = nonEmptyString(args.execution_id);
    if (!id) return null;
    const original = await findVisibleExecutionRow(ctx.db, principal, id);
    if (!original?.workflow_id || original.source_kind !== "saved") return null;
    const workflow = await resolveWorkflowByIdOrSlug(ctx.db, ctx.tenant_id, original.workflow_id);
    if (!workflow || workflowConfirmOverride(overrides, workflow.slug)) return null;
    if (
      !original.workflow_version_id ||
      original.workflow_version_id !== workflow.current_version_id
    )
      return null;
    return {
      tenant_id: ctx.tenant_id,
      workflow_id: original.workflow_id,
      workflow_version_id: original.workflow_version_id,
      execution_environment: original.execution_mode ?? "dev",
    };
  }
  if (tool !== "run_workflow" || args.execute_writes === false) return null;
  const requested =
    args.environment === "dev" || args.environment === "prod" ? args.environment : null;
  if (args.environment !== undefined && requested === null) return null;
  const target = await runWorkflowTargetRef(ctx, nonEmptyString(args.workflow));
  if (target.kind !== "matched") return null;
  const workflow = await resolveWorkflowByIdOrSlug(ctx.db, ctx.tenant_id, target.id);
  if (!workflow || workflowConfirmOverride(overrides, workflow.slug)) return null;
  const expected = nonEmptyString(args.expected_workflow_version_id);
  if (expected && expected !== workflow.current_version_id) return null;
  return {
    tenant_id: ctx.tenant_id,
    workflow_id: target.id,
    workflow_version_id: expected,
    execution_environment:
      requested ?? (await workflowExecutionEnvironment(ctx.db, ctx.tenant_id, target.id)),
  };
}

export interface HeldRunRelease {
  readonly result: ToolResult;
  readonly cover: WorkspaceRuleCover;
}

export async function releaseHeldRunByRule(p: {
  readonly db: Db;
  readonly ctx: ToolContext;
  readonly principal: ResolvedPrincipal | null;
  readonly workflow_id: string;
  readonly workflow_version_id: string;
  readonly environment: "dev" | "prod";
  readonly input: Record<string, unknown>;
  readonly execution_id: string;
  readonly warnings: readonly { readonly code: string; readonly details?: unknown }[] | undefined;
}): Promise<HeldRunRelease | null> {
  const preview = p.warnings?.find((warning) => warning.code === HELD_PREVIEW_WARNING_CODE);
  const principal = p.principal;
  if (!preview || principal?.kind !== "user" || taskRunMarkerOf(p.ctx)) return null;
  const workflow = await resolveWorkflowByIdOrSlug(p.db, p.ctx.tenant_id, p.workflow_id);
  if (!workflow || workflow.current_version_id !== p.workflow_version_id) return null;
  const cover = await loadRuleCover(p.db, () => ({
    tenant_id: p.ctx.tenant_id,
    workflow_id: p.workflow_id,
    workflow_version_id: p.workflow_version_id,
    execution_environment: p.environment,
  }));
  if (!cover) return null;
  try {
    const { releaseHeldWritesByRule } = await import(
      "../../../persistence/auto-persist/rule-release.ts"
    );
    const result = await releaseHeldWritesByRule({
      db: p.db,
      ctx: p.ctx,
      principal,
      tool: `${WORKFLOW_TOOL_PREFIX}${workflow.slug}`,
      args: p.input,
      environment: p.environment,
      prepared_execution_id: p.execution_id,
      preview: (preview.details ?? {}) as { would_write?: unknown },
      cover,
    });
    return result ? { result, cover } : null;
  } catch (error) {
    logger.warn({
      module: "conversation_tool",
      action: "rule_cover.release_failed",
      msg: "a workspace approval rule covers the run, but its held writes could not be released; they stay held",
      tenant_id: p.ctx.tenant_id,
      workflow_id: p.workflow_id,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export async function runWorkflowName(
  ctx: Pick<ToolContext, "db" | "tenant_id" | "getDraft">,
  workflow: unknown,
): Promise<string | null> {
  const ref = nonEmptyString(workflow);
  const named = ref ? await resolveWorkflowByIdOrSlug(ctx.db, ctx.tenant_id, ref) : null;
  return named?.name ?? ctx.getDraft().summary?.active_target?.name ?? null;
}
