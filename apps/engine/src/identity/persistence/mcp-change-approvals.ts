import { eq } from "drizzle-orm";
import { AuditAction, auditAwait } from "../../audit/index.ts";
import { type Executor, tenants } from "../../db/index.ts";

export const MCP_CHANGES_POLICY = "approvals.mcp_changes_without_grant";

export class McpChangeApprovalsError extends Error {
  constructor(readonly code: "tenant_not_found") {
    super(code);
    this.name = "McpChangeApprovalsError";
  }
}

export async function mcpChangesWithoutGrant(db: Executor, tenant_id: string): Promise<boolean> {
  const [row] = await db
    .select({ on: tenants.mcp_changes_without_grant })
    .from(tenants)
    .where(eq(tenants.id, tenant_id))
    .limit(1);
  return row?.on === true;
}

export async function changeMcpChangesWithoutGrant(
  db: Executor,
  change: { readonly tenant_id: string; readonly next: boolean; readonly actor_id: string },
): Promise<{ readonly without_grant: boolean; readonly changed: boolean }> {
  return db.transaction(async (tx) => {
    const [tenant] = await tx
      .select({ on: tenants.mcp_changes_without_grant })
      .from(tenants)
      .where(eq(tenants.id, change.tenant_id))
      .for("update")
      .limit(1);
    if (!tenant) throw new McpChangeApprovalsError("tenant_not_found");
    if (tenant.on === change.next) return { without_grant: tenant.on, changed: false };
    await tx
      .update(tenants)
      .set({ mcp_changes_without_grant: change.next })
      .where(eq(tenants.id, change.tenant_id));
    await auditAwait(
      {
        tenant_id: change.tenant_id,
        actor_type: "user",
        actor_id: change.actor_id,
        action: AuditAction.WORKSPACE_MCP_CHANGE_APPROVALS_CHANGED,
        resource_type: "tenant",
        resource_id: change.tenant_id,
        result: "success",
        before: { mcp_changes_without_grant: tenant.on },
        after: { mcp_changes_without_grant: change.next },
        metadata: { policy: MCP_CHANGES_POLICY },
      },
      tx,
    );
    return { without_grant: change.next, changed: true };
  });
}
