import type { ResolvedPrincipal } from "../auth/index.ts";
import type { Db } from "../db/index.ts";
import { logger } from "../logging/index.ts";
import { invalidateTenantState } from "../operator/index.ts";
import { can } from "../rbac/index.ts";
import {
  activateUnchangedVersion,
  lockActiveWorkflowHead,
  UNCHANGED_EFFECTS_REASON,
  type UnchangedVersionRefusal,
} from "../workflows/index.ts";
import { appendSnapshot, loadDraft } from "./draft.ts";
import { commitWorkflowAtomic } from "./persistence/commit-workflow.ts";
import { holdsDraftSchedule } from "./persistence/final-run-store.ts";
import { readTaskRunScope } from "./service/task-run-access.ts";
import type { ToolContext } from "./tools/index.ts";
import type { DraftDocument } from "./types.ts";

export { UNCHANGED_EFFECTS_REASON };

export type UnchangedRevisionRefusal =
  | UnchangedVersionRefusal
  | "no_permission"
  | "task_run"
  | "not_bound"
  | "schedule_changed"
  | "save_refused"
  | "failed";

export type UnchangedRevision =
  | {
      kind: "activated";
      workflow_id: string;
      workflow_version_id: string;
      previous_version_id: string;
      version: number;
    }
  | { kind: "card"; reason: UnchangedRevisionRefusal };

class KeepTheCard extends Error {
  constructor(readonly reason: UnchangedRevisionRefusal) {
    super(reason);
  }
}

function keep(reason: UnchangedRevisionRefusal): never {
  throw new KeepTheCard(reason);
}

export function boundToWorkflow(draft: DraftDocument, workflow_id: string): boolean {
  return (
    draft.state?.persisted_resources.some(
      (resource) => resource.kind === "workflow" && resource.id === workflow_id,
    ) ?? false
  );
}

function savedVersion(saved: Awaited<ReturnType<typeof commitWorkflowAtomic>>): {
  workflow_id: string | null;
  workflow_version_id: string | null;
} {
  if (!saved.ok) return { workflow_id: null, workflow_version_id: null };
  const result = (saved.data ?? {}) as Record<string, unknown>;
  return {
    workflow_id:
      typeof result.workflow_id === "string"
        ? result.workflow_id
        : (saved.committed_workflow_id ?? null),
    workflow_version_id:
      typeof result.workflow_version_id === "string" ? result.workflow_version_id : null,
  };
}

export async function activateUnchangedRevision(
  db: Db,
  p: {
    tenant_id: string;
    conversation_id: string;
    workflow_id: string;
    principal: ResolvedPrincipal;
  },
): Promise<UnchangedRevision> {
  const context = {
    module: "conversation",
    tenant_id: p.tenant_id,
    conversation_id: p.conversation_id,
    workflow_id: p.workflow_id,
  };
  const permission = await can(db, {
    tenant_id: p.tenant_id,
    principal: p.principal,
    permission: "workflow:write",
    resource: { type: "workflow", id: p.workflow_id },
    quiet: true,
  });
  if (!permission.allow) return { kind: "card", reason: "no_permission" };
  if (await readTaskRunScope(db, p.tenant_id, p.conversation_id))
    return { kind: "card", reason: "task_run" };
  try {
    const activated = await db.transaction(async (tx) => {
      const head = await lockActiveWorkflowHead(tx, p.tenant_id, p.workflow_id);
      if (!head) keep("not_active");
      const draft = (await loadDraft(
        p.tenant_id,
        p.conversation_id,
        tx,
        p.principal,
      )) as DraftDocument;
      if (!boundToWorkflow(draft, p.workflow_id)) keep("not_bound");
      if (await holdsDraftSchedule(tx, p.tenant_id, p.conversation_id)) keep("schedule_changed");
      let savedDraft = draft;
      const ctx: ToolContext = {
        db: tx,
        tenant_id: p.tenant_id,
        conversation_id: p.conversation_id,
        actor_id: p.principal.id,
        principal: p.principal,
        connector_id: null,
        workflow_id: p.workflow_id,
        engineClient: {} as ToolContext["engineClient"],
        getDraft: () => savedDraft,
        setDraft: async (next) => {
          savedDraft = next;
          await appendSnapshot(p.tenant_id, p.conversation_id, next, tx);
        },
        ask_before_writing: true,
      };
      const saved = savedVersion(
        await commitWorkflowAtomic({
          ctx,
          skipPriorApprovalCheck: true,
          expected_draft_version_id: head.draft_version_id,
          reason: "effects_unchanged_revision",
        }),
      );
      if (saved.workflow_id !== p.workflow_id || !saved.workflow_version_id) keep("save_refused");
      const outcome = await activateUnchangedVersion(tx, {
        tenant_id: p.tenant_id,
        workflow_id: p.workflow_id,
        previous_version_id: head.current_version_id,
        workflow_version_id: saved.workflow_version_id,
        principal: p.principal,
        conversation_id: p.conversation_id,
      });
      if (!outcome.ok) keep(outcome.reason);
      return {
        kind: "activated" as const,
        workflow_id: p.workflow_id,
        workflow_version_id: saved.workflow_version_id,
        previous_version_id: head.current_version_id,
        version: outcome.version,
      };
    });
    invalidateTenantState(p.tenant_id);
    logger.info({
      ...context,
      action: "final_run.unchanged_revision_activated",
      msg: "the edit does not widen the confirmed workflow; its approval carried forward without a final-run card",
      workflow_version_id: activated.workflow_version_id,
      previous_version_id: activated.previous_version_id,
    });
    return activated;
  } catch (error) {
    if (error instanceof KeepTheCard) {
      logger.info({
        ...context,
        action: "final_run.unchanged_revision_declined",
        msg: "the edit keeps its final-run card",
        reason: error.reason,
      });
      return { kind: "card", reason: error.reason };
    }
    logger.warn({
      ...context,
      action: "final_run.unchanged_revision_failed",
      msg: "activating the unchanged revision failed; the edit keeps its final-run card",
      err: error instanceof Error ? error.message : String(error),
    });
    return { kind: "card", reason: "failed" };
  }
}
