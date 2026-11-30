import { and, eq, lte } from "drizzle-orm";
import { type Executor, skillResources, skillRevisionBases } from "../../db/index.ts";
export async function revisionBase(db: Executor, tenant: string, id: string) {
  const [base] = await db
    .select()
    .from(skillRevisionBases)
    .where(and(eq(skillRevisionBases.tenant_id, tenant), eq(skillRevisionBases.draft_id, id)));
  return base;
}
export function resourceConditions(tenant: string, id: string, version: number) {
  return and(
    eq(skillResources.tenant_id, tenant),
    eq(skillResources.skill_id, id),
    lte(skillResources.version, version),
  );
}
export function listResourceManifest(db: Executor, tenant: string, id: string, version: number) {
  return db
    .select({ path: skillResources.path, media_type: skillResources.media_type })
    .from(skillResources)
    .where(resourceConditions(tenant, id, version))
    .orderBy(skillResources.path);
}
export function listResourceFiles(db: Executor, tenant: string, id: string, version: number) {
  return db
    .select({
      path: skillResources.path,
      media_type: skillResources.media_type,
      content_base64: skillResources.content_base64,
    })
    .from(skillResources)
    .where(resourceConditions(tenant, id, version))
    .orderBy(skillResources.path);
}
export async function readSkillResource(
  db: Executor,
  tenant: string,
  id: string,
  version: number,
  path: string,
) {
  const [file] = await db
    .select({
      path: skillResources.path,
      media_type: skillResources.media_type,
      content_base64: skillResources.content_base64,
    })
    .from(skillResources)
    .where(and(resourceConditions(tenant, id, version), eq(skillResources.path, path)))
    .limit(1);
  return file ?? null;
}
