import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import {
  executions,
  type ScheduleOccurrenceRow,
  type ScheduleOccurrenceState,
  scheduleOccurrences,
  taskRuns,
} from "../db/schema/index.ts";
import { errorFields, logger } from "../logging/index.ts";
import {
  type OccurrenceRunFailure,
  type OccurrenceRunOutcome,
  type OccurrenceRunRef,
  occurrenceRunFailure,
  occurrenceRunOutcomes,
} from "./occurrence-outcome.ts";
import {
  classifyRun,
  type DueWindow,
  planOccurrenceWrite,
  type SleptAt,
} from "./occurrence-window.ts";

export const SCHEDULE_OCCURRENCE_SKIP_CAP = 100_000;
export const SCHEDULE_OCCURRENCE_RETENTION_DAYS = 90;
export const SCHEDULE_OCCURRENCE_RETENTION_BATCH = 1000;
export const SCHEDULE_OCCURRENCE_PAGE_MAX = 200;

export type OccurrenceSubject =
  | { tenant_id: string; workflow_id: string; schedule_id: string | null }
  | { tenant_id: string; task_id: string };

export interface OccurrenceEntry {
  state: ScheduleOccurrenceState;
  reason_code: string | null;
  started_at?: Date;
  execution_id?: string | null;
  task_run_id?: string | null;
  slept_at?: SleptAt | undefined;
}

export type OccurrenceWindowReader = (after: Date | null) => DueWindow | null;

function subjectFilter(subject: OccurrenceSubject) {
  return and(
    eq(scheduleOccurrences.tenant_id, subject.tenant_id),
    "workflow_id" in subject
      ? eq(scheduleOccurrences.workflow_id, subject.workflow_id)
      : eq(scheduleOccurrences.task_id, subject.task_id),
  );
}

function subjectColumns(subject: OccurrenceSubject) {
  return "workflow_id" in subject
    ? {
        tenant_id: subject.tenant_id,
        workflow_id: subject.workflow_id,
        schedule_id: subject.schedule_id,
      }
    : { tenant_id: subject.tenant_id, task_id: subject.task_id };
}

async function writeOccurrence(
  db: Db,
  subject: OccurrenceSubject,
  entry: OccurrenceEntry,
  window: OccurrenceWindowReader,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [prior] = await tx
      .select({
        id: scheduleOccurrences.id,
        state: scheduleOccurrences.state,
        reason_code: scheduleOccurrences.reason_code,
        last_due_at: scheduleOccurrences.last_due_at,
      })
      .from(scheduleOccurrences)
      .where(subjectFilter(subject))
      .orderBy(desc(scheduleOccurrences.due_at), desc(scheduleOccurrences.created_at))
      .limit(1)
      .for("update");
    const coveredUntil = prior?.last_due_at ?? null;
    if (entry.state === "ran" || entry.state === "ran_late") {
      const started_at = entry.started_at ?? new Date();
      const pendingDue =
        prior && (prior.state === "held" || prior.state === "skipped") ? prior.last_due_at : null;
      const fallbackDue = pendingDue ?? started_at;
      const due = window(coveredUntil) ?? {
        first_due: fallbackDue,
        last_due: fallbackDue,
        count: 1,
      };
      const run = classifyRun(due, started_at, entry.slept_at);
      await tx.insert(scheduleOccurrences).values({
        ...subjectColumns(subject),
        due_at: due.first_due,
        last_due_at: due.last_due,
        started_at,
        state: run.state,
        reason_code: run.reason_code,
        skipped_count: run.skipped_count,
        execution_id: entry.execution_id ?? null,
        task_run_id: entry.task_run_id ?? null,
      });
      return;
    }
    const plan = planOccurrenceWrite(prior ?? null, entry);
    if (plan.kind === "merge" && prior) {
      const more = window(plan.after);
      if (!more) return;
      await tx
        .update(scheduleOccurrences)
        .set({
          last_due_at: more.last_due,
          skipped_count: sql`LEAST(${scheduleOccurrences.skipped_count} + ${more.count}, ${SCHEDULE_OCCURRENCE_SKIP_CAP})`,
          updated_at: new Date(),
        })
        .where(
          and(
            eq(scheduleOccurrences.tenant_id, subject.tenant_id),
            eq(scheduleOccurrences.id, prior.id),
          ),
        );
      return;
    }
    const due =
      window(coveredUntil) ??
      (prior && (prior.state === "held" || prior.state === "skipped")
        ? { first_due: prior.last_due_at, last_due: prior.last_due_at, count: 1 }
        : null);
    if (!due) return;
    await tx.insert(scheduleOccurrences).values({
      ...subjectColumns(subject),
      due_at: due.first_due,
      last_due_at: due.last_due,
      state: entry.state,
      reason_code: entry.reason_code,
      skipped_count: Math.min(due.count, SCHEDULE_OCCURRENCE_SKIP_CAP),
    });
  });
}

export async function recordScheduleOccurrence(
  db: Db,
  subject: OccurrenceSubject,
  entry: OccurrenceEntry,
  window: OccurrenceWindowReader,
): Promise<void> {
  try {
    await writeOccurrence(db, subject, entry, window);
  } catch (error) {
    logger.warn({
      module: "scheduler",
      action: "schedule_occurrence.record_failed",
      msg: "a schedule occurrence was not recorded; the schedule itself is unaffected",
      tenant_id: subject.tenant_id,
      state: entry.state,
      reason_code: entry.reason_code,
      ...errorFields(error),
    });
  }
}

function occurrenceCursorFilter(tenant_id: string, before: Date, beforeId?: string) {
  if (!beforeId) return lt(scheduleOccurrences.due_at, before);
  const anchorCreatedAt = sql`(SELECT anchor.created_at FROM subkit.schedule_occurrences AS anchor WHERE anchor.tenant_id = ${tenant_id} AND anchor.id = ${beforeId})`;
  return sql`(${scheduleOccurrences.due_at}, ${scheduleOccurrences.created_at}, ${scheduleOccurrences.id}) < (${before.toISOString()}::timestamptz, ${anchorCreatedAt}, ${beforeId}::uuid)`;
}

export async function listScheduleOccurrences(
  db: Db,
  subject: { tenant_id: string; workflow_id: string } | { tenant_id: string; task_id: string },
  page: { limit: number; before?: Date; beforeId?: string },
): Promise<ScheduleOccurrenceRow[]> {
  const limit = Math.max(1, Math.min(page.limit, SCHEDULE_OCCURRENCE_PAGE_MAX));
  const cursor = page.before
    ? occurrenceCursorFilter(subject.tenant_id, page.before, page.beforeId)
    : null;
  return db
    .select()
    .from(scheduleOccurrences)
    .where(
      and(
        eq(scheduleOccurrences.tenant_id, subject.tenant_id),
        "workflow_id" in subject
          ? eq(scheduleOccurrences.workflow_id, subject.workflow_id)
          : eq(scheduleOccurrences.task_id, subject.task_id),
        ...(cursor ? [cursor] : []),
      ),
    )
    .orderBy(
      desc(scheduleOccurrences.due_at),
      desc(scheduleOccurrences.created_at),
      desc(scheduleOccurrences.id),
    )
    .limit(limit);
}

export interface RunOccurrence {
  readonly state: ScheduleOccurrenceState;
  readonly reason_code: string | null;
  readonly skipped_count: number;
  readonly planned_at: string;
  readonly started_at: string | null;
}

export async function readRunOccurrences(
  db: Db,
  tenant_id: string,
  runs: { execution_ids: readonly string[] } | { task_run_ids: readonly string[] },
): Promise<Map<string, RunOccurrence>> {
  const [column, ids] =
    "execution_ids" in runs
      ? [scheduleOccurrences.execution_id, runs.execution_ids]
      : [scheduleOccurrences.task_run_id, runs.task_run_ids];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      run_id: column,
      state: scheduleOccurrences.state,
      reason_code: scheduleOccurrences.reason_code,
      skipped_count: scheduleOccurrences.skipped_count,
      due_at: scheduleOccurrences.due_at,
      started_at: scheduleOccurrences.started_at,
    })
    .from(scheduleOccurrences)
    .where(and(eq(scheduleOccurrences.tenant_id, tenant_id), inArray(column, [...ids])));
  return new Map(
    rows.flatMap((row) =>
      row.run_id === null
        ? []
        : [
            [
              row.run_id,
              {
                state: row.state,
                reason_code: row.reason_code,
                skipped_count: row.skipped_count,
                planned_at: row.due_at.toISOString(),
                started_at: row.started_at?.toISOString() ?? null,
              },
            ] as const,
          ],
    ),
  );
}

export const MISSED_SCHEDULE_LIMIT = 500;

export interface MissedScheduleRuns {
  readonly schedule_id: string;
  readonly workflow_id: string;
  readonly name: string | null;
  readonly count: number;
  readonly since: string;
  readonly reasons: readonly string[];
}

export async function readMissedScheduleRuns(
  db: Db,
  tenant_id: string,
): Promise<MissedScheduleRuns[]> {
  const result = await db.execute(sql`
    SELECT schedules.id AS schedule_id, workflows.id AS workflow_id, workflows.name,
           SUM(missed.skipped_count)::int AS count, MIN(missed.due_at) AS since,
           array_remove(array_agg(DISTINCT missed.reason_code), NULL) AS reasons
      FROM subkit.schedule_occurrences AS missed
      JOIN subkit.workflows_schedules AS schedules
        ON schedules.id = missed.schedule_id AND schedules.tenant_id = missed.tenant_id
      JOIN subkit.workflows AS workflows
        ON workflows.id = schedules.workflow_id AND workflows.tenant_id = schedules.tenant_id
     WHERE missed.tenant_id = ${tenant_id}
       AND missed.state IN ('skipped', 'held')
       AND missed.reason_code IS DISTINCT FROM 'calendar_weekend'
       AND missed.reason_code IS DISTINCT FROM 'calendar_skip_date'
       AND NOT schedules.paused
       AND workflows.deleted_at IS NULL
       AND workflows.lifecycle = 'active'
       AND NOT EXISTS (
         SELECT 1 FROM subkit.executions AS later
          WHERE later.tenant_id = missed.tenant_id
            AND later.workflow_id = schedules.workflow_id
            AND later.request_source = 'scheduler'
            AND later.status = 'succeeded'
            AND later.created_at > missed.last_due_at)
     GROUP BY schedules.id, workflows.id, workflows.name
     ORDER BY MIN(missed.due_at), schedules.id
     LIMIT ${MISSED_SCHEDULE_LIMIT}
  `);
  return result.rows.map((row) => ({
    schedule_id: String(row.schedule_id),
    workflow_id: String(row.workflow_id),
    name: typeof row.name === "string" ? row.name : null,
    count: Number(row.count),
    since: new Date(String(row.since)).toISOString(),
    reasons: Array.isArray(row.reasons) ? row.reasons.map(String) : [],
  }));
}

export interface MissedTaskRuns {
  readonly task_id: string;
  readonly count: number;
  readonly since: string;
  readonly reasons: readonly string[];
}

export async function readMissedTaskRuns(
  db: Db,
  tenant_id: string,
  task_ids: readonly string[],
): Promise<Map<string, MissedTaskRuns>> {
  if (task_ids.length === 0) return new Map();
  const result = await db.execute(sql`
    SELECT missed.task_id, SUM(missed.skipped_count)::int AS count, MIN(missed.due_at) AS since,
           array_remove(array_agg(DISTINCT missed.reason_code), NULL) AS reasons
      FROM subkit.schedule_occurrences AS missed
     WHERE missed.tenant_id = ${tenant_id}
       AND missed.task_id IN (${sql.join(
         task_ids.map((id) => sql`${id}::uuid`),
         sql`, `,
       )})
       AND missed.state IN ('skipped', 'held')
       AND missed.reason_code IS DISTINCT FROM 'calendar_weekend'
       AND missed.reason_code IS DISTINCT FROM 'calendar_skip_date'
       AND NOT EXISTS (
         SELECT 1 FROM subkit.task_runs AS later
          WHERE later.tenant_id = missed.tenant_id
            AND later.task_id = missed.task_id
            AND later.trigger <> 'manual'
            AND later.state IN ('result_ready', 'completed')
            AND later.created_at > missed.last_due_at)
     GROUP BY missed.task_id
  `);
  return new Map(
    result.rows.map((row) => {
      const task_id = String(row.task_id);
      return [
        task_id,
        {
          task_id,
          count: Number(row.count),
          since: new Date(String(row.since)).toISOString(),
          reasons: Array.isArray(row.reasons) ? row.reasons.map(String).sort() : [],
        },
      ] as const;
    }),
  );
}

export interface OccurrenceRun {
  readonly outcome: OccurrenceRunOutcome | null;
  readonly failure: OccurrenceRunFailure | null;
}

export async function readOccurrenceRunOutcomes(
  db: Db,
  tenant_id: string,
  rows: readonly OccurrenceRunRef[],
): Promise<Map<string, OccurrenceRun>> {
  const executionIds = rows.flatMap((row) => (row.execution_id ? [row.execution_id] : []));
  const taskRunIds = rows.flatMap((row) => (row.task_run_id ? [row.task_run_id] : []));
  const [executionRows, taskRunRows] = await Promise.all([
    executionIds.length === 0
      ? []
      : db
          .select({ id: executions.id, status: executions.status, failure: executions.failure })
          .from(executions)
          .where(and(eq(executions.tenant_id, tenant_id), inArray(executions.id, executionIds))),
    taskRunIds.length === 0
      ? []
      : db
          .select({ id: taskRuns.id, state: taskRuns.state })
          .from(taskRuns)
          .where(and(eq(taskRuns.tenant_id, tenant_id), inArray(taskRuns.id, taskRunIds))),
  ]);
  const byExecution = new Map(executionRows.map((row) => [row.id, row]));
  const outcomes = occurrenceRunOutcomes(rows, {
    executions: new Map(executionRows.map((row) => [row.id, row.status])),
    task_runs: new Map(taskRunRows.map((row) => [row.id, row.state])),
  });
  return new Map(
    rows.map((row) => {
      const execution = row.execution_id ? byExecution.get(row.execution_id) : undefined;
      return [
        row.id,
        {
          outcome: outcomes.get(row.id) ?? null,
          failure: occurrenceRunFailure(execution?.status, execution?.failure),
        },
      ];
    }),
  );
}

export async function runScheduleOccurrenceRetention(now: Date, db: Db): Promise<number> {
  const cutoff = new Date(
    now.getTime() - SCHEDULE_OCCURRENCE_RETENTION_DAYS * 86_400_000,
  ).toISOString();
  try {
    // tenant-filter:exempt — bounded global retention keys each row by id and tenant and rechecks its age.
    const result = await db.execute(sql`
      WITH candidates AS MATERIALIZED (
        SELECT id,tenant_id FROM subkit.schedule_occurrences
        WHERE created_at < ${cutoff}::timestamptz
        ORDER BY created_at,id
        LIMIT ${SCHEDULE_OCCURRENCE_RETENTION_BATCH}
        FOR UPDATE SKIP LOCKED
      )
      DELETE FROM subkit.schedule_occurrences AS occurrences USING candidates
      WHERE occurrences.id=candidates.id AND occurrences.tenant_id=candidates.tenant_id
        AND occurrences.created_at < ${cutoff}::timestamptz
      RETURNING occurrences.id
    `);
    const deleted = result.rows.length;
    logger.info({
      module: "scheduler",
      action: "schedule_occurrence_retention.completed",
      msg: "schedule occurrence retention sweep completed",
      retention_days: SCHEDULE_OCCURRENCE_RETENTION_DAYS,
      deleted,
    });
    return deleted;
  } catch (error) {
    logger.warn({
      module: "scheduler",
      action: "schedule_occurrence_retention.sweep_failed",
      msg: "schedule occurrence retention sweep failed",
      ...errorFields(error),
    });
    return 0;
  }
}
