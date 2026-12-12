import { and, eq, inArray } from "drizzle-orm";
import {
  type AuditEntry,
  type AuditRunContext,
  auditEntryExecutionId,
  auditRunTrigger,
  sanitizeForAudit,
} from "../../audit/index.ts";
import { type Executor, executions, workflows, workflowVersions } from "../../db/index.ts";
import { resolveExecutionCallerActor } from "../caller-origin.ts";

export async function loadAuditRunContexts(
  db: Executor,
  tenant_id: string,
  entries: readonly Pick<AuditEntry, "resource_type" | "resource_id" | "metadata">[],
): Promise<ReadonlyMap<string, AuditRunContext>> {
  const ids = [...new Set(entries.flatMap((entry) => auditEntryExecutionId(entry) ?? []))];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: executions.id,
      workflow_id: executions.workflow_id,
      workflow_version_id: executions.workflow_version_id,
      caller_context: executions.caller_context,
      caller_origin: executions.caller_origin,
      origin_source: executions.origin_source,
      request_source: executions.request_source,
      execution_authority_id: executions.execution_authority_id,
      tool_approval_id: executions.tool_approval_id,
      workflow_name: workflows.name,
      workflow_version: workflowVersions.version,
    })
    .from(executions)
    .leftJoin(
      workflows,
      and(eq(workflows.tenant_id, executions.tenant_id), eq(workflows.id, executions.workflow_id)),
    )
    .leftJoin(
      workflowVersions,
      and(
        eq(workflowVersions.tenant_id, executions.tenant_id),
        eq(workflowVersions.id, executions.workflow_version_id),
      ),
    )
    .where(and(eq(executions.tenant_id, tenant_id), inArray(executions.id, ids)));
  return new Map(
    rows.map((row) => {
      const actor = resolveExecutionCallerActor(tenant_id, row.caller_context, row.caller_origin);
      const name = row.workflow_name?.trim();
      return [
        row.id,
        {
          execution_id: row.id,
          workflow_id: row.workflow_id,
          workflow_name: name ? sanitizeForAudit(name) : null,
          workflow_version_id: row.workflow_version_id,
          workflow_version: row.workflow_version ?? null,
          trigger: auditRunTrigger({
            actor_type: actor.actor_type,
            origin_source: row.origin_source,
            request_source: row.request_source,
            approved: Boolean(row.execution_authority_id || row.tool_approval_id),
          }),
          actor_type: actor.actor_type,
          actor_id: actor.actor_id,
        },
      ] as const;
    }),
  );
}
