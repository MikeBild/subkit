import { and, eq, sql } from "drizzle-orm";
import { auditAwait } from "../audit/audit.ts";
import {
  recordRuleDecision,
  recordToolPolicyConfirmationRequired,
} from "../audit/recorders/index.ts";
import { AuditAction } from "../audit/types.ts";
import type { ResolvedPrincipal } from "../auth/types.ts";
import type { Db } from "../db/client.ts";
import { conversationMessages, conversationToolCalls } from "../db/schema/index.ts";
import {
  APPROVAL_CLASSES_POLICY,
  approvalClassAllows,
  askBeforeWritingFor,
  chosenAskBeforeWriting,
  type ExternalCall,
  type ExternalReceipt,
  isSwitchableApprovalClass,
  resolveExternalPolicy,
  resolveFileEgress,
} from "../identity/index.ts";
import { logger } from "../logging/index.ts";
import {
  recordConfirmationTransition,
  recordToolPolicyDecision,
} from "../observability/instrumentation.ts";
import { enrichActiveSpan, toolSpanAttributes } from "../observability/tracing.ts";
import {
  type ApprovalExecutionMode,
  type ApprovalVia,
  recordApprovalSkippedByPolicy,
  requestApproval,
} from "../tools/approval.ts";
import {
  approvalClassReason,
  builtinConfirmationReason,
  type PolicyDecideInput,
  type PolicyDecision,
  policyDecide,
  runConfirmationReason,
} from "../tools/policy.ts";
import type {
  ConfirmationReason,
  ConfirmReason,
  ToolCategory,
  ToolModeRule,
  ToolPolicyMode,
} from "../tools/types.ts";
import { approvalClassFor } from "./approval-class-gate.ts";
import type { ConversationSurface } from "./lifecycle-view.ts";
import type { ToolEffect, ToolPrecheck, ToolResult } from "./tools/index.ts";

export type ConfirmationState =
  | "proposed"
  | "tested"
  | "confirmed"
  | "partial"
  | "declined"
  | "expired"
  | "oauth_success"
  | "oauth_failure";

export interface InteractionLogEntry {
  type: string;
  ts: string;
  meta?: Record<string, unknown>;
}

function transcriptMarkerFor(state: ConfirmationState, tool: string | undefined): string | null {
  const label = tool ?? "action";
  switch (state) {
    case "confirmed":
      return `✓ Approved: ${label}`;
    case "declined":
      return `✗ Declined: ${label}`;
    case "partial":
      return `◐ Partially approved: ${label}`;
    case "oauth_success":
      return `✓ OAuth completed: ${label}`;
    case "oauth_failure":
      return `✗ OAuth failed: ${label}`;
    default:
      return null;
  }
}

function keepingPolicyRecord(data: Record<string, unknown>) {
  const kept = (key: string) =>
    sql`CASE WHEN jsonb_exists(${conversationToolCalls.confirmation_data}, ${key}) THEN jsonb_build_object(${key}::text, ${conversationToolCalls.confirmation_data} -> ${key}) ELSE '{}'::jsonb END`;
  return sql`${JSON.stringify(data)}::jsonb || ${kept("policy")} || ${kept("rule_offer")} || ${kept("device")} || ${kept("device_step")} || ${kept("device_pending")}`;
}

export async function recordTransition(
  db: Db,
  params: {
    tool_call_id: string;
    tenant_id: string;
    to_state: ConfirmationState;
    data?: Record<string, unknown>;
    actor_id?: string | null;
    tool?: string;
    conversation_id?: string;
  },
): Promise<void> {
  const entry: InteractionLogEntry = {
    type: `user_${params.to_state}`,
    ts: new Date().toISOString(),
    ...(params.actor_id || params.data
      ? {
          meta: {
            ...(params.actor_id ? { actor_id: params.actor_id } : {}),
            ...(params.data ?? {}),
          },
        }
      : {}),
  };
  await db
    .update(conversationToolCalls)
    .set({
      confirmation_state: params.to_state,
      ...(params.data !== undefined ? { confirmation_data: keepingPolicyRecord(params.data) } : {}),
      interaction_log: sql`COALESCE(${conversationToolCalls.interaction_log}, '[]'::jsonb) || ${JSON.stringify(
        [entry],
      )}::jsonb`,
    })
    .where(
      and(
        eq(conversationToolCalls.id, params.tool_call_id),
        eq(conversationToolCalls.tenant_id, params.tenant_id),
      ),
    );

  if (params.conversation_id) {
    const marker = transcriptMarkerFor(params.to_state, params.tool);
    if (marker) {
      await db.insert(conversationMessages).values({
        tenant_id: params.tenant_id,
        conversation_id: params.conversation_id,
        role: "user",
        content: {
          kind: "confirmation_decision",
          text: marker,
          tool: params.tool ?? null,
          to_state: params.to_state,
          tool_call_id: params.tool_call_id,
        } as Record<string, unknown>,
      });
    }
  }

  recordConfirmationTransition({ to_state: params.to_state, tool: params.tool ?? "unknown" });
}

export function isTerminalState(s: ConfirmationState): boolean {
  return (
    s === "confirmed" ||
    s === "partial" ||
    s === "declined" ||
    s === "expired" ||
    s === "oauth_success" ||
    s === "oauth_failure"
  );
}

export type GateOutcome =
  | "proceed"
  | "confirm"
  | "refused"
  | "unavailable"
  | "duplicate_pending"
  | "approval_failed";

export interface GateRecord {
  readonly tool: string;
  readonly category: ToolCategory;
  readonly rule: ConfirmReason;
  readonly mode: ToolPolicyMode;
  readonly outcome: GateOutcome;
  readonly surface: ConversationSurface;
  readonly tenant_id: string;
  readonly conversation_id: string | null;
}

export interface WorkspaceRuleCover {
  readonly rule_ids: readonly string[];
  readonly revision: number;
  readonly workflow_id: string;
}

export async function recordWorkspaceRuleApproval(
  db: Db,
  p: {
    readonly tenant_id: string;
    readonly principal: ResolvedPrincipal;
    readonly tool: string;
    readonly conversation_id: string | null;
    readonly cover: WorkspaceRuleCover;
  },
): Promise<void> {
  await auditAwait(
    {
      tenant_id: p.tenant_id,
      actor_id: p.principal.id,
      actor_type: p.principal.kind,
      action: AuditAction.WORKSPACE_EXTERNAL_APPROVAL_USED,
      resource_type: "workflow",
      resource_id: p.cover.workflow_id,
      result: "success",
      metadata: {
        approval_kind: "rule",
        rule_ids: [...p.cover.rule_ids],
        revision: p.cover.revision,
        tool: p.tool,
        ...(p.conversation_id ? { conversation_id: p.conversation_id } : {}),
      },
    },
    db,
  );
  for (const rule_id of p.cover.rule_ids)
    await recordRuleDecision(
      {
        tenant_id: p.tenant_id,
        actor_id: p.principal.id,
        actor_type: p.principal.kind,
        rule_id,
        outcome: "allowed",
      },
      db,
    );
}

export interface ConfirmGateInput extends PolicyDecideInput {
  readonly db: Db;
  readonly tenant_id: string;
  readonly principal: ResolvedPrincipal | null;
  readonly external_call?: ExternalCall;
  readonly verified_claim?: boolean;
  readonly approval_tool: string;
  readonly via: ApprovalVia;
  readonly record_surface: ConversationSurface;
  readonly conversation_id: string | null;
  readonly actor_id: string | null;
  readonly execution_mode: ApprovalExecutionMode | null;
  readonly precheck: (() => Promise<ToolPrecheck>) | null;
  /** A workflow run: the approval (or workflow) id its confirmation names as the Run row. */
  readonly run_rule_id?: string;
  readonly pause_blocked: boolean;
  readonly confirmation_kind: string | null;
  readonly environment?: string;
}

type ConfirmGateResult =
  | {
      kind: "proceed";
      external_receipt?: ExternalReceipt;
      decision: Extract<PolicyDecision, { kind: "proceed" }>;
      record: GateRecord;
    }
  | { kind: "unavailable"; reason: string; record: GateRecord }
  | { kind: "refused"; result: ToolResult; record: GateRecord }
  | { kind: "duplicate_pending"; record: GateRecord }
  | {
      kind: "needs_confirm";
      approval_id: string | null;
      approval_url: string | null;
      effect: ToolEffect | null;
      rule: ToolModeRule;
      reason: ConfirmationReason;
      record: GateRecord;
    }
  | { kind: "approval_failed"; error: unknown; record: GateRecord };

export type GateRecordInput = Pick<
  ConfirmGateInput,
  "approval_tool" | "category" | "record_surface" | "tenant_id" | "conversation_id"
>;

export function gateRecordFor(
  input: GateRecordInput,
  decision: PolicyDecision,
  outcome: GateOutcome,
  rule: ConfirmReason = decision.rule,
): GateRecord {
  return {
    tool: input.approval_tool,
    category: input.category,
    rule,
    mode: decision.mode,
    outcome,
    surface: input.record_surface,
    tenant_id: input.tenant_id,
    conversation_id: input.conversation_id,
  };
}

export function logGateDecision(record: GateRecord): void {
  logger.debug({
    module: "conversation_loop",
    action: "tool_policy.resolved",
    msg: "resolved tool execution mode",
    tenant_id: record.tenant_id,
    ...(record.conversation_id ? { conversation_id: record.conversation_id } : {}),
    tool: record.tool,
    category: record.category,
    mode: record.mode,
    rule: record.rule,
    outcome: record.outcome,
    surface: record.surface,
  });
  recordToolPolicyDecision(record);
  enrichActiveSpan(toolSpanAttributes({ rule: record.rule, mode: record.mode }));
}

function emitted<T extends ConfirmGateResult>(result: T): T {
  logGateDecision(result.record);
  return result;
}

async function recordConfirmationRequired(p: {
  db: Db;
  tenant_id: string;
  actor_id: string | null;
  actor_type: "user" | "system_account" | "system" | "unknown";
  conversation_id: string;
  tool: string;
  mode: ToolPolicyMode;
  confirmation_kind: string | null;
  resolver_reason: ConfirmReason;
  environment: string | undefined;
}): Promise<void> {
  await recordToolPolicyConfirmationRequired({
    tenant_id: p.tenant_id,
    actor_id: p.actor_id,
    actor_type: p.actor_type,
    executor: p.db,
    conversation_id: p.conversation_id,
    tool: p.tool,
    mode: p.mode,
    confirmation_kind: p.confirmation_kind,
    resolver_reason: p.resolver_reason,
    ...(p.environment !== undefined ? { environment: p.environment } : {}),
  }).catch((err: unknown) => {
    logger.warn({
      module: "conversation_loop",
      action: "tool_policy.audit_failed",
      msg: "failed to record tool_policy.confirmation_required audit",
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      tool: p.tool,
      error: err instanceof Error ? err.message : String(err),
    });
  });
}

export interface ConfirmationSkipped {
  readonly tool: string;
  readonly conversation_id: string;
  readonly environment: string;
  readonly covering_authority_id: string;
}

export function confirmationSkippedMetadata(p: ConfirmationSkipped): Record<string, string> {
  return {
    tool: p.tool,
    conversation_id: p.conversation_id,
    environment: p.environment,
    resolver_reason: "authority_covered",
    covering_authority_id: p.covering_authority_id,
    class: "run",
    rule_id: p.covering_authority_id,
  };
}

async function claimSkippedRecord(
  p: { readonly db: Db; readonly tenant_id: string },
  tool_call_id: string,
  metadata: Record<string, string>,
): Promise<boolean> {
  const entry: InteractionLogEntry = {
    type: "confirmation_skipped",
    ts: new Date().toISOString(),
    meta: metadata,
  };
  const recorded = JSON.stringify({ resolver_reason: metadata.resolver_reason });
  const claimed = await p.db
    .update(conversationToolCalls)
    .set({
      confirmation_data: sql`COALESCE(${conversationToolCalls.confirmation_data}, '{}'::jsonb) || ${JSON.stringify(
        metadata,
      )}::jsonb`,
      interaction_log: sql`COALESCE(${conversationToolCalls.interaction_log}, '[]'::jsonb) || ${JSON.stringify(
        [entry],
      )}::jsonb`,
    })
    .where(
      and(
        eq(conversationToolCalls.id, tool_call_id),
        eq(conversationToolCalls.tenant_id, p.tenant_id),
        sql`NOT (COALESCE(${conversationToolCalls.confirmation_data}, '{}'::jsonb) @> ${recorded}::jsonb)`,
      ),
    )
    .returning({ id: conversationToolCalls.id });
  if (claimed.length > 0) return true;
  const [known] = await p.db
    .select({ id: conversationToolCalls.id })
    .from(conversationToolCalls)
    .where(
      and(
        eq(conversationToolCalls.id, tool_call_id),
        eq(conversationToolCalls.tenant_id, p.tenant_id),
      ),
    )
    .limit(1);
  return known === undefined;
}

export async function recordConfirmationSkipped(
  p: ConfirmationSkipped & {
    readonly db: Db;
    readonly tenant_id: string;
    readonly tool_call_id: string | null;
    readonly actor_id: string | null;
    readonly actor_type: "user" | "system_account" | "system" | "unknown";
  },
): Promise<void> {
  const metadata = confirmationSkippedMetadata(p);
  try {
    if (p.tool_call_id !== null && !(await claimSkippedRecord(p, p.tool_call_id, metadata))) return;
    await auditAwait(
      {
        tenant_id: p.tenant_id,
        actor_type: p.actor_type,
        actor_id: p.actor_id,
        action: AuditAction.TOOL_POLICY_CONFIRMATION_SKIPPED,
        resource_type: "conversation",
        resource_id: p.conversation_id,
        result: "success",
        reason: "authority_covered",
        metadata: { ...metadata, actor: p.actor_id },
      },
      p.db,
    );
  } catch (err: unknown) {
    logger.warn({
      module: "conversation_loop",
      action: "tool_policy.audit_failed",
      msg: "failed to record tool_policy.confirmation_skipped",
      tenant_id: p.tenant_id,
      conversation_id: p.conversation_id,
      tool: p.tool,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function classCandidate(input: ConfirmGateInput): boolean {
  return (
    input.external_call === undefined &&
    input.principal !== null &&
    input.overrides?.[input.tool] !== "confirm_before_execution" &&
    input.tool === input.approval_tool
  );
}

async function askedOnlyByDefault(input: ConfirmGateInput, rule: ToolModeRule): Promise<boolean> {
  if (rule === "write_gate") return true;
  if (rule !== "ask_before_writing" || input.principal?.kind !== "user") return false;
  const chosen = await chosenAskBeforeWriting(input.db, {
    tenant_id: input.tenant_id,
    user_id: input.principal.id,
  });
  if (chosen !== null) return false;
  const without = policyDecide({ ...input, ask_before_writing: false });
  return without.kind === "proceed" || without.rule === "write_gate";
}

export async function runConfirmGate(input: ConfirmGateInput): Promise<ConfirmGateResult> {
  const source = input.principal?.auth_source?.kind;
  const fullConnector = input.tool === "call_connector" && input.args.response_mode === "full";
  const externalSource =
    input.task_run !== true &&
    source !== "task_run" &&
    (input.via === "mcp" ||
      source === "api_key" ||
      source === "mcp_oauth" ||
      source === "token_exchange");
  const externalFull = fullConnector && externalSource;
  const externalFile =
    (input.tool === "read_file" || input.tool === "download_file") &&
    externalSource &&
    !!input.principal;
  const internalFull =
    fullConnector &&
    !externalFull &&
    (input.task_run === true || source === "task_run" || source === "browser_session");
  const classifiedFull =
    !!input.principal && !!input.external_call && (externalFull || internalFull);
  let decision = policyDecide(
    classifiedFull ? { ...input, args: { ...input.args, response_mode: "sample" } } : input,
  );
  const egressRule =
    externalFull && input.external_call && input.principal && !input.verified_claim
      ? await resolveExternalPolicy(input.db, input.tenant_id, {
          ...input.external_call,
          class: "egress",
        })
      : externalFile && !input.verified_claim
        ? await resolveFileEgress(input.db, input.tenant_id, input.args.file)
        : null;
  let workspaceRule: Awaited<ReturnType<typeof resolveExternalPolicy>> = null;
  if (
    input.external_call &&
    input.principal &&
    !input.verified_claim &&
    decision.kind !== "not_available_on_surface"
  ) {
    workspaceRule = await resolveExternalPolicy(input.db, input.tenant_id, {
      ...input.external_call,
      task_id:
        input.principal.auth_source?.kind === "task_run"
          ? input.principal.auth_source.task_id
          : (input.external_call.task_id ?? null),
    });
    const existingApproval =
      decision.kind === "proceed" &&
      (decision.rule === "connector_trust" || decision.rule === "standing_rule");
    if (workspaceRule) {
      const write = workspaceRule.write;
      const chosenAsk = write && (await askBeforeWritingFor(input.db, input, false));
      const personalAsk =
        chosenAsk && !(decision.kind === "proceed" && decision.rule === "standing_rule");
      const protectedCall =
        (write && personalAsk) ||
        input.execution_data_transfer ||
        (input.args.response_mode === "full" &&
          !classifiedFull &&
          !(input.tool === "call_connector" && input.task_run === true)) ||
        decision.rule === "inline_credential" ||
        input.overrides?.[input.tool] === "confirm_before_execution";
      if (
        protectedCall ||
        (workspaceRule.mode === "ask" &&
          (workspaceRule.reason === "workspace_external_rule" || !existingApproval))
      ) {
        decision = {
          kind: "needs_confirm",
          mode: "confirm_before_execution",
          rule: personalAsk
            ? "ask_before_writing"
            : protectedCall
              ? decision.rule
              : workspaceRule.reason,
        };
      } else if (workspaceRule.mode === "allow") {
        decision = {
          kind: "proceed",
          mode: "no_confirm",
          rule: "workspace_external_rule",
          skip_reason: "mode_not_confirm_before_execution",
        };
      }
    } else if (
      decision.kind === "proceed" &&
      decision.rule === "connector_trust" &&
      input.category === "tenant_write" &&
      (await askBeforeWritingFor(input.db, input, false))
    ) {
      decision = {
        kind: "needs_confirm",
        mode: "confirm_before_execution",
        rule: "ask_before_writing",
      };
    }
  }
  let egressAsks = false;
  if (
    (externalFull || externalFile) &&
    !input.verified_claim &&
    decision.kind !== "not_available_on_surface" &&
    !input.prior_approval &&
    egressRule?.mode !== "allow"
  ) {
    egressAsks = true;
    decision = {
      kind: "needs_confirm",
      mode: "confirm_before_execution",
      rule: "computed_from_input",
    };
  }
  const approvalClass = approvalClassFor(input.approval_tool, input.args);
  let changeSkipped = false;
  if (
    decision.kind === "needs_confirm" &&
    approvalClass !== null &&
    classCandidate(input) &&
    (await askedOnlyByDefault(input, decision.rule))
  ) {
    if (approvalClass === "credentials") {
      decision = { ...decision, rule: "inline_credential" };
    } else if (!isSwitchableApprovalClass(approvalClass)) {
      decision = { ...decision, rule: "write_gate" };
    } else if (await approvalClassAllows(input.db, input.tenant_id, approvalClass)) {
      decision = {
        kind: "proceed",
        mode: "no_confirm",
        rule: "workspace_change_rule",
        skip_reason: "mode_not_confirm_before_execution",
      };
      changeSkipped = true;
    } else {
      decision = { ...decision, rule: "write_gate" };
    }
  }
  if (
    decision.kind === "needs_confirm" &&
    decision.rule === "ask_before_writing" &&
    input.principal?.kind === "user" &&
    (await chosenAskBeforeWriting(input.db, {
      tenant_id: input.tenant_id,
      user_id: input.principal.id,
    })) === null
  ) {
    decision = { ...decision, rule: "write_gate" };
  }
  const recordInput: GateRecordInput = {
    approval_tool: input.approval_tool,
    category: input.category,
    record_surface: input.record_surface,
    tenant_id: input.tenant_id,
    conversation_id: input.conversation_id,
  };
  const record = (outcome: GateOutcome): GateRecord =>
    gateRecordFor(recordInput, decision, outcome);

  if (decision.kind === "not_available_on_surface") {
    return emitted({ kind: "unavailable", reason: decision.reason, record: record("unavailable") });
  }
  if (decision.kind === "proceed") {
    if (workspaceRule && decision.rule === "workspace_external_rule" && input.principal) {
      const check = await input.precheck?.();
      if (check && !check.ok)
        return emitted({ kind: "refused", result: check.result, record: record("refused") });
      await auditAwait(
        {
          tenant_id: input.tenant_id,
          actor_id: input.principal.id,
          actor_type: input.principal.kind,
          action: AuditAction.WORKSPACE_EXTERNAL_APPROVAL_USED,
          resource_type: "connector",
          resource_id: workspaceRule.connector_id ?? input.tenant_id,
          result: "success",
          metadata: {
            approval_kind: "rule",
            rule_ids: workspaceRule.rule_id ? [workspaceRule.rule_id] : [],
            revision: workspaceRule.revision,
            operation: workspaceRule.operation,
            tool: input.approval_tool,
          },
        },
        input.db,
      );
    }
    if (changeSkipped && input.principal) {
      const check = await input.precheck?.();
      if (check && !check.ok)
        return emitted({ kind: "refused", result: check.result, record: record("refused") });
      await recordApprovalSkippedByPolicy({
        db: input.db,
        principal: input.principal,
        tool: input.approval_tool,
        via: input.via,
        args: input.args,
        policy: APPROVAL_CLASSES_POLICY,
        reason: approvalClass ?? "approval_class",
      });
    }
    for (const skippedRule of [
      egressRule?.mode === "allow" ? egressRule : null,
      workspaceRule?.mode === "allow" && decision.rule === "workspace_external_rule"
        ? workspaceRule
        : null,
    ]) {
      if (!skippedRule || !input.principal) continue;
      await auditAwait(
        {
          tenant_id: input.tenant_id,
          actor_id: input.principal.id,
          actor_type: input.principal.kind,
          action: AuditAction.TOOL_POLICY_CONFIRMATION_SKIPPED,
          resource_type: "connector",
          resource_id: skippedRule.connector_id,
          result: "success",
          metadata: {
            class: skippedRule.class ?? (skippedRule.write ? "write" : "read"),
            rule_id: skippedRule.rule_id,
            actor: input.principal.id,
            tool: input.tool,
          },
        },
        input.db,
      );
      if (skippedRule.rule_id)
        await recordRuleDecision(
          {
            tenant_id: input.tenant_id,
            actor_id: input.principal.id,
            actor_type: input.principal.kind,
            rule_id: skippedRule.rule_id,
            outcome: "allowed",
          },
          input.db,
        );
    }
    if (
      input.principal &&
      (changeSkipped ||
        decision.rule === "connector_trust" ||
        decision.skip_reason !== "mode_not_confirm_before_execution")
    ) {
      await auditAwait(
        {
          tenant_id: input.tenant_id,
          actor_id: input.principal.id,
          actor_type: input.principal.kind,
          action: AuditAction.TOOL_POLICY_CONFIRMATION_SKIPPED,
          resource_type: "tool",
          resource_id: input.tenant_id,
          result: "success",
          metadata: {
            class: changeSkipped ? "write" : "guard",
            rule_id: changeSkipped ? `${APPROVAL_CLASSES_POLICY}.${approvalClass}` : decision.rule,
            actor: input.principal.id,
            tool: input.tool,
            skip_reason: decision.skip_reason,
          },
        },
        input.db,
      );
    }
    return emitted({
      kind: "proceed",
      decision,
      ...(workspaceRule?.mode === "allow" ? { external_receipt: workspaceRule } : {}),
      record: record("proceed"),
    });
  }

  let effect: ToolEffect | null = null;
  if (input.precheck) {
    const checked = await input.precheck();
    if (!checked.ok) {
      return emitted({ kind: "refused", result: checked.result, record: record("refused") });
    }
    effect = checked.effect ?? null;
  }

  if (input.pause_blocked) {
    return emitted({ kind: "duplicate_pending", record: record("duplicate_pending") });
  }

  if (input.conversation_id !== null) {
    await recordConfirmationRequired({
      db: input.db,
      tenant_id: input.tenant_id,
      actor_id: input.actor_id,
      actor_type: input.principal?.kind ?? (input.actor_id === null ? "system" : "unknown"),
      conversation_id: input.conversation_id,
      tool: input.approval_tool,
      mode: decision.mode,
      confirmation_kind: input.confirmation_kind,
      resolver_reason: decision.rule,
      environment: input.environment,
    });
  }

  const decidingRule = egressAsks
    ? egressRule
    : decision.rule === "workspace_external_rule"
      ? workspaceRule
      : null;
  const reasonClass = egressAsks ? "egress" : decidingRule?.write ? "write" : "read";
  const ruleId = decidingRule?.rule_id ?? (egressAsks ? "egress|workspace|*|*" : null);
  const reason: ConfirmationReason = ruleId
    ? {
        class: reasonClass,
        rule_id: ruleId,
        scope: decidingRule?.scope ?? "workspace",
        change_url: `/cockpit/settings?area=rules&rule_id=${encodeURIComponent(ruleId)}`,
      }
    : input.run_rule_id
      ? runConfirmationReason(input.run_rule_id)
      : decision.rule === "write_gate" && approvalClass && isSwitchableApprovalClass(approvalClass)
        ? approvalClassReason(approvalClass)
        : builtinConfirmationReason(decision.rule);

  if (!input.principal) {
    logger.warn({
      module: "conversation_tool",
      action: "policy.gate_no_principal",
      msg: "policy gate paused a tool with no resolvable principal — no approval could be minted, so the operator's confirmation cannot release it",
      tenant_id: input.tenant_id,
      ...(input.conversation_id ? { conversation_id: input.conversation_id } : {}),
      tool: input.approval_tool,
    });
    return emitted({
      kind: "needs_confirm",
      approval_id: null,
      approval_url: null,
      effect,
      rule: decision.rule,
      reason,
      record: record("confirm"),
    });
  }

  const approval_id = crypto.randomUUID();
  try {
    const requested = await requestApproval({
      db: input.db,
      principal: input.principal,
      approval_id,
      tool: input.approval_tool,
      surface: input.surface,
      via: input.via,
      reason: decision.rule,
      confirmation_reason: reason,
      ...(egressAsks && !externalFile && egressRule?.connector_id && egressRule.operation
        ? {
            egress_target: {
              class: "egress" as const,
              area: egressRule.area,
              connector_id: egressRule.connector_id,
              operation: egressRule.operation,
              revision: egressRule.revision,
            },
          }
        : {}),
      execution_mode: input.execution_mode,
      args: input.args,
      approval_class: approvalClass,
    });
    return emitted({
      kind: "needs_confirm",
      approval_id,
      approval_url: requested.approval_url,
      effect,
      rule: decision.rule,
      reason,
      record: record("confirm"),
    });
  } catch (error) {
    logger.error({
      module: "conversation_tool",
      action: "policy.gate_approval_failed",
      msg: "could not persist the approval for a policy-gated tool call; nothing ran",
      tenant_id: input.tenant_id,
      ...(input.conversation_id ? { conversation_id: input.conversation_id } : {}),
      tool: input.approval_tool,
      error: error instanceof Error ? error.message : String(error),
    });
    return emitted({ kind: "approval_failed", error, record: record("approval_failed") });
  }
}

export async function openHeldWritesApproval(p: {
  readonly db: Db;
  readonly principal: ResolvedPrincipal;
  readonly tool: string;
  readonly args: Record<string, unknown>;
  readonly environment: ApprovalExecutionMode;
  readonly prepared_execution_id: string;
  readonly preview: { readonly would_write?: unknown } | undefined;
  readonly conversation_id: string;
  readonly actor_id: string | null;
  readonly record_surface: ConversationSurface;
  readonly decision: PolicyDecision;
  readonly confirmation_reason?: ConfirmationReason;
}): Promise<{ approval_id: string; approval_url: string | null; record: GateRecord }> {
  const recordInput: GateRecordInput = {
    approval_tool: p.tool,
    category: "tenant_write",
    record_surface: p.record_surface,
    tenant_id: p.principal.tenant_id,
    conversation_id: p.conversation_id,
  };
  await recordConfirmationRequired({
    db: p.db,
    tenant_id: p.principal.tenant_id,
    actor_id: p.actor_id,
    actor_type: p.principal.kind,
    conversation_id: p.conversation_id,
    tool: p.tool,
    mode: p.decision.mode,
    confirmation_kind: "external_write",
    resolver_reason: "held_writes",
    environment: p.environment,
  });
  const approval_id = crypto.randomUUID();
  try {
    const requested = await requestApproval({
      db: p.db,
      principal: p.principal,
      approval_id,
      tool: p.tool,
      surface: "chat",
      via: "chat",
      reason: "held_writes",
      ...(p.confirmation_reason ? { confirmation_reason: p.confirmation_reason } : {}),
      execution_mode: p.environment,
      args: p.args,
      prepared_execution_id: p.prepared_execution_id,
      preview: p.preview,
    });
    const record = gateRecordFor(recordInput, p.decision, "confirm", "held_writes");
    logGateDecision(record);
    return { approval_id, approval_url: requested.approval_url ?? null, record };
  } catch (error) {
    logGateDecision(gateRecordFor(recordInput, p.decision, "approval_failed", "held_writes"));
    throw error;
  }
}
