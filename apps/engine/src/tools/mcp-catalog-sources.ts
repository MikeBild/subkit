import { and, desc, eq, isNull } from "drizzle-orm";
import type { ResolvedPrincipal } from "../auth/types.ts";
import type { Db } from "../db/client.ts";
import { connectors, skills } from "../db/index.ts";
import { resourceAccess } from "../rbac/index.ts";

export async function listActivePromptSkills(
  db: Db,
  tenantId: string,
  principal: ResolvedPrincipal | null,
) {
  if (!principal) return [];
  const access = await resourceAccess(db, {
    tenant_id: tenantId,
    principal,
    permission: "skill:read",
    resource_type: "skill",
    quiet: true,
  });
  if (!access.any) return [];
  const rows = await db
    .select({
      id: skills.id,
      title: skills.title,
      description: skills.description,
      arguments: skills.arguments,
      scope: skills.scope,
    })
    .from(skills)
    .where(and(eq(skills.tenant_id, tenantId), eq(skills.lifecycle, "active")))
    .orderBy(desc(skills.created_at), skills.id);
  return rows.filter((row) => access.allows(row.id));
}

export async function listResourceConnectors(db: Db, tenantId: string) {
  return db
    .select({
      id: connectors.id,
      slug: connectors.slug,
      display_name: connectors.display_name,
      driver: connectors.driver,
    })
    .from(connectors)
    .where(and(eq(connectors.tenant_id, tenantId), isNull(connectors.deleted_at)))
    .orderBy(desc(connectors.created_at));
}
