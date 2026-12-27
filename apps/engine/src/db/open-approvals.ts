import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Executor } from "./client.ts";
import { toolApprovals } from "./schema/tool_approvals.ts";
import { withTenantScope } from "./tenant-scope.ts";

export async function readOpenApprovals(db: Executor, tenant_id: string, tool: string) {
  return withTenantScope(db, tenant_id, (tx) =>
    tx
      .select({
        id: toolApprovals.id,
        tenant_id: toolApprovals.tenant_id,
        expires_at: toolApprovals.expires_at,
        preview_ciphertext: toolApprovals.preview_ciphertext,
        preview_iv: toolApprovals.preview_iv,
        preview_auth_tag: toolApprovals.preview_auth_tag,
      })
      .from(toolApprovals)
      .where(
        and(
          eq(toolApprovals.tenant_id, tenant_id),
          eq(toolApprovals.tool, tool),
          isNull(toolApprovals.granted_at),
          isNull(toolApprovals.declined_at),
          isNull(toolApprovals.consumed_at),
          gt(toolApprovals.expires_at, sql`now()`),
        ),
      )
      .orderBy(toolApprovals.created_at),
  );
}
