import type { Db } from "../db/index.ts";
import {
  type MissedScheduleRuns,
  readMissedScheduleRuns,
} from "../scheduler/public/missed-runs.ts";
import { attentionHref, type Candidate, type TenantFacts } from "./attention-readers.ts";

export function missedScheduleCandidate(fact: MissedScheduleRuns): Candidate {
  return {
    source: "schedules",
    resource: { type: "workflow", id: fact.workflow_id },
    item: {
      id: `schedule-missed:${fact.schedule_id}`,
      class: "failing",
      severity: "notice",
      kind: "workflow",
      subject: { kind: "workflow", id: fact.workflow_id, name: fact.name },
      reason: "schedule_runs_missed",
      trigger: { kind: "schedule", name: null },
      cause_class: null,
      counts: { missed_runs: fact.count },
      since: fact.since,
      deadline: null,
      detail: fact.reasons.join(", ") || null,
      actions: [
        {
          verb: "open",
          href: attentionHref.automation(fact.workflow_id),
          primary: true,
          permission: "workflow:read",
        },
      ],
    },
  };
}

export function mergeMissedSchedules(
  facts: TenantFacts,
  missed: readonly MissedScheduleRuns[],
): TenantFacts {
  const covered = new Set(
    facts.candidates.flatMap(({ item }) =>
      item.subject?.kind === "workflow" ? [item.subject.id] : [],
    ),
  );
  const fresh = missed.filter((fact) => !covered.has(fact.workflow_id));
  return fresh.length === 0
    ? facts
    : { ...facts, candidates: [...facts.candidates, ...fresh.map(missedScheduleCandidate)] };
}

export async function withMissedSchedules(
  db: Db,
  tenantId: string,
  facts: TenantFacts,
): Promise<TenantFacts> {
  if (facts.sources.schedules === "failed") return facts;
  try {
    return mergeMissedSchedules(facts, await readMissedScheduleRuns(db, tenantId));
  } catch {
    return { ...facts, sources: { ...facts.sources, schedules: "failed" } };
  }
}
