import { and, desc, eq, sql } from "drizzle-orm";
import { type Executor, workflowExecutionAuthorities } from "../../db/index.ts";
import { observeWorkflowAuthority } from "../authority-observation.ts";
import {
  summarizeAuthorityEnvironments,
  type VersionedWorkflowAuthority,
  type WorkflowAuthorityEnvironmentSummary,
} from "../operating-status.ts";
import { loadWorkflowReadFacts, type WorkflowReadFacts } from "../read-facts.ts";

export type WorkflowAuthorityEnvironments = Record<
  "dev" | "prod",
  WorkflowAuthorityEnvironmentSummary | null
>;

export async function loadWorkflowAuthorityEnvironments(
  db: Executor,
  tenant_id: string,
  workflow: { id: string; lifecycle: string; current_version_id: string | null },
): Promise<WorkflowAuthorityEnvironments> {
  const rows = await db
    .select()
    .from(workflowExecutionAuthorities)
    .where(
      and(
        eq(workflowExecutionAuthorities.tenant_id, tenant_id),
        eq(workflowExecutionAuthorities.workflow_id, workflow.id),
      ),
    )
    .orderBy(desc(workflowExecutionAuthorities.created_at), desc(workflowExecutionAuthorities.id));
  if (rows.length === 0) return { dev: null, prod: null };
  const clock = await db.execute<{ now: Date }>(sql`SELECT clock_timestamp() AS now`);
  const at = clock.rows[0]?.now;
  if (!at) throw new Error("database clock unavailable");
  const now = new Date(at);
  let facts: WorkflowReadFacts | undefined;
  try {
    facts = await loadWorkflowReadFacts(db, tenant_id, [workflow.id], rows);
  } catch {
    facts = undefined;
  }
  try {
    const observed: VersionedWorkflowAuthority[] = [];
    for (const row of rows) {
      observed.push({
        ...(await observeWorkflowAuthority(db, row, workflow, now, facts)),
        workflow_version_id: row.workflow_version_id,
        version: facts?.versions.get(row.workflow_version_id)?.version ?? null,
      });
    }
    return summarizeAuthorityEnvironments(observed);
  } catch {
    return summarizeAuthorityEnvironments(null);
  }
}
