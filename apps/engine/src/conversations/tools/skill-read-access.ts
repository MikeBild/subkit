import { resourceAccess } from "../../rbac/index.ts";
import type { ToolContext } from "./index.ts";
import { resolveConversationPrincipal } from "./permission-gate.ts";

export async function skillReadAccess(ctx: ToolContext): Promise<(id: string) => boolean> {
  const principal = ctx.principal ?? (await resolveConversationPrincipal(ctx));
  if (!principal) return () => ctx.engineClient.context.actor_type === "system";
  const access = await resourceAccess(ctx.db, {
    tenant_id: ctx.tenant_id,
    principal,
    permission: "skill:read",
    resource_type: "skill",
    quiet: true,
  });
  return access.allows;
}
