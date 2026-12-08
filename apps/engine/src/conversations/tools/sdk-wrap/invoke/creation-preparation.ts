import { resolveWorkflowByIdOrSlug } from "../../../../workflows/index.ts";
import type { ToolContext } from "../../index.ts";
import { taskRunMarkerOf } from "../task-run-guard.ts";

type CreationContext = Pick<ToolContext, "db" | "tenant_id" | "getDraft" | "task_run">;

function ownResource(ctx: CreationContext, kind: "connector" | "workflow", id: unknown): boolean {
  return (
    typeof id === "string" &&
    (ctx.getDraft().state?.persisted_resources ?? []).some(
      (resource) => resource.kind === kind && resource.id === id,
    )
  );
}

function connectorDraftPreparation(ctx: CreationContext, args: Record<string, unknown>): boolean {
  if (args.credential !== undefined && args.credential !== null) return false;
  if (args.force_save === true) return false;
  if (args.environment !== undefined && args.environment !== "dev") return false;
  const saved = ctx.getDraft().connector?.saved_connector_id ?? null;
  return saved === null || ownResource(ctx, "connector", saved);
}

async function heldScheduleDraft(
  ctx: CreationContext,
  args: Record<string, unknown>,
): Promise<boolean> {
  if (!ownResource(ctx, "workflow", args.workflow_id)) return false;
  const workflow = await resolveWorkflowByIdOrSlug(
    ctx.db,
    ctx.tenant_id,
    args.workflow_id as string,
  );
  return workflow !== null && workflow.current_version_id === null;
}

export async function preparesOpenCreation(
  ctx: CreationContext & Pick<ToolContext, "conversation_id">,
  tool: string,
  args: Record<string, unknown>,
): Promise<boolean> {
  if (!ctx.conversation_id || taskRunMarkerOf(ctx)) return false;
  if (tool === "save_connector_draft") return connectorDraftPreparation(ctx, args);
  if (tool === "create_schedule") return heldScheduleDraft(ctx, args);
  return false;
}
