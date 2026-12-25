import type { Db } from "../db/index.ts";
import { attentionHref, type Candidate, type TenantFacts } from "./attention-readers.ts";
import { readInvalidTimeZones, type TimeZoneFact } from "./persistence/invalid-time-zones.ts";

export function invalidTimeZoneCandidate(fact: TimeZoneFact): Candidate {
  return {
    source: "schedules",
    resource: { type: "workflow", id: fact.workflow_id },
    item: {
      id: `schedule-timezone:${fact.schedule_id}`,
      class: "stopped",
      severity: "urgent",
      kind: "workflow",
      subject: { kind: "workflow", id: fact.workflow_id, name: fact.name },
      reason: "schedule_timezone_invalid",
      trigger: { kind: "schedule", name: null },
      cause_class: null,
      counts: {},
      since: fact.created_at.toISOString(),
      deadline: null,
      detail: fact.timezone,
      actions: [
        {
          verb: "open",
          href: attentionHref.automation(fact.workflow_id),
          primary: true,
          permission: "workflow:write",
        },
      ],
    },
  };
}

export async function withInvalidTimeZones(
  db: Db,
  tenantId: string,
  facts: TenantFacts,
): Promise<TenantFacts> {
  if (facts.sources.schedules === "failed") return facts;
  try {
    const invalid = await readInvalidTimeZones(db, tenantId);
    return invalid.length === 0
      ? facts
      : { ...facts, candidates: [...facts.candidates, ...invalid.map(invalidTimeZoneCandidate)] };
  } catch {
    return { ...facts, sources: { ...facts.sources, schedules: "failed" } };
  }
}
