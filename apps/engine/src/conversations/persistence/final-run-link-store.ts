import {
  FINAL_RUN_LINK_FIELD,
  FINAL_RUN_LINK_TOOL,
  finalRunLinkOf,
} from "@shared/final-run-link.ts";
import { and, eq, isNull, sql } from "drizzle-orm";
import {
  conversationElicitations,
  type Db,
  type Executor,
  toolApprovals,
  withTenantScope,
} from "../../db/index.ts";

export async function consumeFinalRunLink(
  exec: Executor,
  tenant_id: string,
  input: unknown,
): Promise<void> {
  const link = finalRunLinkOf(input);
  if (!link) return;
  await withTenantScope(exec, tenant_id, (tx) =>
    tx
      .update(toolApprovals)
      .set({ consumed_at: new Date() })
      .where(
        and(
          eq(toolApprovals.tenant_id, tenant_id),
          eq(toolApprovals.id, link.approval_id),
          eq(toolApprovals.tool, FINAL_RUN_LINK_TOOL),
          isNull(toolApprovals.consumed_at),
        ),
      ),
  );
}

export async function readFinalRunApproval(db: Db, tenant_id: string, approval_id: string) {
  const [approval] = await withTenantScope(db, tenant_id, (tx) =>
    tx
      .select({
        principal_id: toolApprovals.principal_id,
        args_hash: toolApprovals.args_hash,
        expired: sql<boolean>`${toolApprovals.expires_at} <= now()`,
      })
      .from(toolApprovals)
      .where(and(eq(toolApprovals.tenant_id, tenant_id), eq(toolApprovals.id, approval_id)))
      .limit(1),
  );
  return approval ?? null;
}

export async function findFinalRunCardByLink(db: Db, tenant_id: string, approval_id: string) {
  const [card] = await db
    .select()
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, tenant_id),
        sql`${conversationElicitations.input}->${FINAL_RUN_LINK_FIELD}->>'approval_id' = ${approval_id}`,
      ),
    )
    .limit(1);
  return card ?? null;
}
