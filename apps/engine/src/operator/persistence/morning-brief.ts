import { and, eq, inArray, isNull, lte, min, sql } from "drizzle-orm";
import { connectors, type Executor, workflows } from "../../db/index.ts";

export const MORNING_BRIEF_TEMPLATES = ["google-gmail", "google-calendar"] as const;

export interface MorningBriefFacts {
  connected_since: Date | null;
  workflow_exists: boolean;
}

export async function readMorningBriefFacts(
  db: Executor,
  tenantId: string,
  connectedBefore: Date,
  slugPrefix: string,
): Promise<MorningBriefFacts> {
  const [row] = await db
    .select({
      since: min(connectors.created_at),
      workflow: sql<boolean>`exists (select 1 from ${workflows} where ${workflows.tenant_id} = ${tenantId} and ${workflows.slug} like ${`${slugPrefix}%`})`,
    })
    .from(connectors)
    .where(
      and(
        eq(connectors.tenant_id, tenantId),
        eq(connectors.enabled, true),
        isNull(connectors.deleted_at),
        inArray(connectors.template_slug, [...MORNING_BRIEF_TEMPLATES]),
        lte(connectors.created_at, connectedBefore),
      ),
    );
  return { connected_since: row?.since ?? null, workflow_exists: row?.workflow === true };
}
