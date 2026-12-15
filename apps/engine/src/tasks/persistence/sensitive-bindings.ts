import { and, eq, inArray } from "drizzle-orm";
import { type Executor, workflows, workflowVersions } from "../../db/index.ts";
import { executableDefinition } from "../../workflows/index.ts";

function isSensitive(dag: unknown): boolean {
  try {
    return executableDefinition(dag).execution_privacy === "sensitive";
  } catch {
    return false;
  }
}

export async function sensitiveBoundWorkflows(
  tx: Executor,
  tenant_id: string,
  workflow_ids: readonly string[],
): Promise<{ id: string; name: string }[]> {
  if (workflow_ids.length === 0) return [];
  const rows = await tx
    .select({ id: workflows.id, name: workflows.name, dag: workflowVersions.dag })
    .from(workflows)
    .innerJoin(
      workflowVersions,
      and(
        eq(workflowVersions.tenant_id, workflows.tenant_id),
        eq(workflowVersions.id, workflows.current_version_id),
      ),
    )
    .where(and(eq(workflows.tenant_id, tenant_id), inArray(workflows.id, [...workflow_ids])));
  return rows.filter((row) => isSensitive(row.dag)).map(({ id, name }) => ({ id, name }));
}
