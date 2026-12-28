import { and, eq, isNull } from "drizzle-orm";
import {
  connectors,
  type Executor,
  workflowExecutionAuthorities,
  workflows,
  workflowVersions,
} from "../../db/index.ts";
import {
  type AuthorityChangeFacts,
  authorityLive,
} from "../../workflows/public/authority-change.ts";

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

export async function findApprovalAuthorityFacts(
  db: Executor,
  tenant_id: string,
  ref: TargetRef,
): Promise<AuthorityChangeFacts | null> {
  const [current] = await db
    .select({
      workflow_id: workflows.id,
      workflow_version_id: workflowVersions.id,
      version: workflowVersions.version,
      recorded_growth: workflowVersions.authority_growth,
    })
    .from(workflows)
    .innerJoin(
      workflowVersions,
      and(
        eq(workflowVersions.tenant_id, workflows.tenant_id),
        eq(workflowVersions.id, workflows.current_version_id),
      ),
    )
    .where(
      and(
        eq(workflows.tenant_id, tenant_id),
        "id" in ref ? eq(workflows.id, ref.id) : eq(workflows.slug, ref.slug),
        isNull(workflows.deleted_at),
      ),
    )
    .limit(1);
  if (!current?.recorded_growth) return null;
  const approvals = await db
    .select({ environment: workflowExecutionAuthorities.execution_environment })
    .from(workflowExecutionAuthorities)
    .where(
      and(
        eq(workflowExecutionAuthorities.tenant_id, tenant_id),
        eq(workflowExecutionAuthorities.workflow_id, current.workflow_id),
        eq(workflowExecutionAuthorities.workflow_version_id, current.workflow_version_id),
        authorityLive(),
      ),
    );
  return {
    workflow_version_id: current.workflow_version_id,
    version: current.version,
    recorded_growth: current.recorded_growth,
    approved_environments: approvals.map((row) => row.environment),
  };
}
