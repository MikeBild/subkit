import { and, eq } from "drizzle-orm";
import { type Executor, workflowVersions } from "../../db/index.ts";
import { type WorkflowDef, WorkflowDefSchema } from "../types.ts";

export async function loadVersionDefinition(
  db: Executor,
  tenant_id: string,
  version_id: string,
): Promise<WorkflowDef | null> {
  const [row] = await db
    .select({ dag: workflowVersions.dag })
    .from(workflowVersions)
    .where(and(eq(workflowVersions.tenant_id, tenant_id), eq(workflowVersions.id, version_id)))
    .limit(1);
  const parsed = WorkflowDefSchema.safeParse(row?.dag);
  return parsed.success ? parsed.data : null;
}
