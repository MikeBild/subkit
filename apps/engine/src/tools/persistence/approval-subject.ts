import { and, eq, isNull } from "drizzle-orm";
import { connectors, type Executor, workflows } from "../../db/index.ts";

export async function findApprovalSubjectWorkflow(
  db: Executor,
  tenant_id: string,
  workflow_id: string,
) {
  const [current] = await db
    .select({ name: workflows.name, slug: workflows.slug })
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, tenant_id),
        eq(workflows.id, workflow_id),
        isNull(workflows.deleted_at),
      ),
    )
    .limit(1);
  return current ?? null;
}

type TargetRef = { readonly id: string } | { readonly slug: string };

export async function findApprovalTargetWorkflow(db: Executor, tenant_id: string, ref: TargetRef) {
  const [row] = await db
    .select({ id: workflows.id, name: workflows.name, slug: workflows.slug })
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, tenant_id),
        "id" in ref ? eq(workflows.id, ref.id) : eq(workflows.slug, ref.slug),
        isNull(workflows.deleted_at),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function findApprovalTargetConnectors(
  db: Executor,
  tenant_id: string,
  ref: TargetRef,
) {
  return await db
    .select({
      id: connectors.id,
      name: connectors.display_name,
      slug: connectors.slug,
      environment: connectors.environment,
    })
    .from(connectors)
    .where(
      and(
        eq(connectors.tenant_id, tenant_id),
        "id" in ref ? eq(connectors.id, ref.id) : eq(connectors.slug, ref.slug),
        isNull(connectors.deleted_at),
      ),
    )
    .limit(2);
}
