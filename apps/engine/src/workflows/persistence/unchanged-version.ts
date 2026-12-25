import { and, eq } from "drizzle-orm";
import { type Executor, workflowExecutionAuthorities, workflowVersions } from "../../db/index.ts";
import { authorityLive } from "../authority-live.ts";

export async function readVersionRow(db: Executor, tenant_id: string, id: string) {
  const [row] = await db
    .select({
      id: workflowVersions.id,
      dag: workflowVersions.dag,
      version: workflowVersions.version,
    })
    .from(workflowVersions)
    .where(and(eq(workflowVersions.tenant_id, tenant_id), eq(workflowVersions.id, id)))
    .limit(1);
  return row ?? null;
}

export async function holdsLiveProductionAuthority(
  db: Executor,
  tenant_id: string,
  version_id: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: workflowExecutionAuthorities.id })
    .from(workflowExecutionAuthorities)
    .where(
      and(
        eq(workflowExecutionAuthorities.tenant_id, tenant_id),
        eq(workflowExecutionAuthorities.workflow_version_id, version_id),
        eq(workflowExecutionAuthorities.execution_environment, "prod"),
        authorityLive(),
      ),
    )
    .limit(1);
  return row !== undefined;
}
