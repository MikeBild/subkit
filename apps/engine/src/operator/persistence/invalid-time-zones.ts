import { and, eq, isNull } from "drizzle-orm";
import { type Db, workflows, workflowsSchedules } from "../../db/index.ts";
import { isIanaTimeZone } from "../../workflows/index.ts";

export interface TimeZoneFact {
  schedule_id: string;
  workflow_id: string;
  name: string | null;
  timezone: string;
  created_at: Date;
}

export async function readInvalidTimeZones(db: Db, tenantId: string): Promise<TimeZoneFact[]> {
  const rows = await db
    .select({
      schedule_id: workflowsSchedules.id,
      workflow_id: workflows.id,
      name: workflows.name,
      timezone: workflowsSchedules.timezone,
      created_at: workflowsSchedules.created_at,
    })
    .from(workflowsSchedules)
    .innerJoin(
      workflows,
      and(
        eq(workflows.id, workflowsSchedules.workflow_id),
        eq(workflows.tenant_id, workflowsSchedules.tenant_id),
      ),
    )
    .where(
      and(
        eq(workflowsSchedules.tenant_id, tenantId),
        eq(workflowsSchedules.paused, false),
        isNull(workflows.deleted_at),
        eq(workflows.lifecycle, "active"),
      ),
    )
    .orderBy(workflowsSchedules.created_at, workflowsSchedules.id);
  return rows.filter((row) => !isIanaTimeZone(row.timezone));
}
