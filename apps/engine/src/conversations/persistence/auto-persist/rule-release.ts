import type { ResolvedPrincipal } from "../../../auth/index.ts";
import type { Db } from "../../../db/index.ts";
import { grantApproval, requestApproval } from "../../../tools/index.ts";
import { humanChatAnswer } from "../../answer-actor.ts";
import { recordWorkspaceRuleApproval, type WorkspaceRuleCover } from "../../confirmation.ts";
import type { ToolContext, ToolResult } from "../../tools/index.ts";
import { commitHeldWorkflowWrites } from "./held-writes-kind.ts";

export async function releaseHeldWritesByRule(p: {
  readonly db: Db;
  readonly ctx: ToolContext;
  readonly principal: ResolvedPrincipal;
  readonly tool: string;
  readonly args: Record<string, unknown>;
  readonly environment: "dev" | "prod";
  readonly prepared_execution_id: string;
  readonly preview: { readonly would_write?: unknown } | undefined;
  readonly cover: WorkspaceRuleCover;
}): Promise<ToolResult | null> {
  if (p.principal.kind !== "user") return null;
  const approval_id = crypto.randomUUID();
  await requestApproval({
    db: p.db,
    principal: p.principal,
    approval_id,
    tool: p.tool,
    surface: "chat",
    via: "chat",
    reason: "workspace_external_rule",
    execution_mode: p.environment,
    args: p.args,
    prepared_execution_id: p.prepared_execution_id,
    preview: p.preview,
  });
  const granted = await grantApproval({
    db: p.db,
    approval_id,
    tenant_id: p.ctx.tenant_id,
    granted_by_user_id: p.principal.id,
    via: "chat",
    origin: {
      approval_kind: "rule",
      rule_ids: p.cover.rule_ids.join(","),
      rule_revision: String(p.cover.revision),
    },
  });
  if (!granted.ok) return null;
  await recordWorkspaceRuleApproval(p.db, {
    tenant_id: p.ctx.tenant_id,
    principal: p.principal,
    tool: p.tool,
    conversation_id: p.ctx.conversation_id,
    cover: p.cover,
  });
  return commitHeldWorkflowWrites(
    {
      p: {
        tenant_id: p.ctx.tenant_id,
        conversation_id: p.ctx.conversation_id,
        actor_id: p.ctx.actor_id ?? null,
        principal: p.principal,
        answer_actor: humanChatAnswer(p.principal),
        elicitation_output: null,
        elicitation: { id: approval_id, tool_name: "ask_user_confirm", input: null },
        db: p.db,
      },
      intent: {
        kind: "commit_held_workflow_writes",
        payload: { tool: p.tool, approval_id },
        description: `Perform the held write steps of ${p.tool} under a workspace approval rule.`,
      },
      ctx: p.ctx,
    },
    p.tool,
  );
}
