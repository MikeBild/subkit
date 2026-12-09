import { and, eq, inArray } from "drizzle-orm";
import { type Executor, workflowVersions } from "../../db/index.ts";

export async function isNewerWorkflowVersion(
  db: Executor,
  input: { tenant_id: string; workflow_id: string; earlier_id: string; later_id: string },
): Promise<boolean> {
  const rows = await db
    .select({ id: workflowVersions.id, version: workflowVersions.version })
    .from(workflowVersions)
    .where(
      and(
        eq(workflowVersions.tenant_id, input.tenant_id),
        eq(workflowVersions.workflow_id, input.workflow_id),
        inArray(workflowVersions.id, [input.earlier_id, input.later_id]),
      ),
    );
  const earlier = rows.find((row) => row.id === input.earlier_id);
  const later = rows.find((row) => row.id === input.later_id);
  return earlier !== undefined && later !== undefined && later.version > earlier.version;
}
