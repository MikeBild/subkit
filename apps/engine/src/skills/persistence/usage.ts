import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { AuditAction } from "../../audit/index.ts";
import type { Executor } from "../../db/index.ts";
import { auditLog } from "../../db/index.ts";

import { now } from "../../utils/index.ts";

export interface SkillUsageDay {
  date: string;
  count: number;
}

export async function skillUsageDaily(
  tenantId: string,
  skillIds: string[],
  db: Executor,
): Promise<Map<string, SkillUsageDay[]>> {
  const usage = new Map<string, SkillUsageDay[]>();
  if (skillIds.length === 0) return usage;
  const start = new Date(now());
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  start.setUTCDate(start.getUTCDate() - 13);
  const skillId = sql<string>`${auditLog.metadata}->>'skill_id'`;
  const day = sql<string>`to_char(${auditLog.ts} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const rows = await db
    .select({
      skill_id: skillId,
      date: day,
      count: sql<number>`count(*)::int`,
    })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, tenantId),
        eq(auditLog.action, AuditAction.CONVERSATION_SKILL_LOADED),
        eq(auditLog.resource_type, "conversation"),
        eq(auditLog.result, "success"),
        inArray(auditLog.reason, ["skill_loaded", "skill_re_promoted"]),
        inArray(skillId, skillIds),
        gte(auditLog.ts, start),
        lt(auditLog.ts, end),
      ),
    )
    .groupBy(skillId, day)
    .orderBy(asc(day));
  for (const row of rows) {
    const days = usage.get(row.skill_id) ?? [];
    days.push({ date: row.date, count: row.count });
    usage.set(row.skill_id, days);
  }
  return usage;
}
