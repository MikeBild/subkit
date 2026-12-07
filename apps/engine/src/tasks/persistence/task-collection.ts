import { countFacets, stateFacet } from "@shared/collection-facets.ts";
import { TASK_COLLECTION_STATES, type TaskCollectionState } from "@shared/collection-states.ts";
import { and, eq, type SQL, sql } from "drizzle-orm";
import {
  afterKey,
  type Executor,
  formatCollectionCursor,
  type KeyColumn,
  type KeyDirection,
  keyOrder,
  keySelect,
  parseCollectionCursor,
  taskRuns,
  tasks,
} from "../../db/index.ts";
import { rowToTask } from "../service/shared.ts";
import { type ListTasksParams, listFilter } from "../service/tasks.ts";
import type { Task } from "../types.ts";

export {
  TASK_COLLECTION_STATES,
  TASK_STATE_DESCRIPTION,
  type TaskCollectionState,
} from "@shared/collection-states.ts";

export const TASK_NEEDS_RUN_STATES = ["failed", "waiting", "result_ready"] as const;

export const TASK_NEEDS_HOLD_REASONS = [
  "grant_required",
  "grant_expired",
  "grant_exhausted",
  "grant_fingerprint_mismatch",
  "ai_access_missing",
] as const;

export interface TaskFacets {
  state: Record<"all" | TaskCollectionState, number>;
  category: Record<string, number>;
}

export interface TaskCollectionParams extends ListTasksParams {
  state?: TaskCollectionState | undefined;
  cursor?: string | undefined;
  facets?: boolean;
}

export interface TaskCollectionPage {
  items: Task[];
  total: number;
  next_cursor: string | null;
  facets: TaskFacets | null;
}

function textList(values: readonly string[]): SQL {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );
}

export function taskStateExpression(): SQL<TaskCollectionState> {
  const latestRunState = sql`(
    SELECT ${taskRuns.state}::text FROM ${taskRuns}
    WHERE ${taskRuns.tenant_id} = ${tasks.tenant_id} AND ${taskRuns.task_id} = ${tasks.id}
    ORDER BY ${taskRuns.created_at} DESC, ${taskRuns.id} DESC
    LIMIT 1
  )`;
  return sql<TaskCollectionState>`CASE
    WHEN ${tasks.paused_at} IS NOT NULL THEN 'paused'
    WHEN ${latestRunState} IN (${textList(TASK_NEEDS_RUN_STATES)}) THEN 'needs'
    WHEN ${tasks.admission_hold_reason} IN (${textList(TASK_NEEDS_HOLD_REASONS)}) THEN 'needs'
    ELSE 'on'
  END`;
}

export function taskKeyColumns(p: Pick<ListTasksParams, "sort" | "order">): KeyColumn[] {
  const direction: KeyDirection = (p.order ?? (p.sort === "name" ? "asc" : "desc")) as KeyDirection;
  const sort: KeyColumn =
    p.sort === "name"
      ? { expr: tasks.name, direction }
      : p.sort === "created_at"
        ? { expr: tasks.created_at, direction, cast: "timestamptz" }
        : { expr: tasks.updated_at, direction, cast: "timestamptz" };
  return [sort, { expr: tasks.id, direction: "asc", cast: "uuid" }];
}

export function taskCursorScope(p: Pick<ListTasksParams, "sort" | "order">): string {
  return `tasks:${p.sort ?? "updated_at"}:${p.order ?? "default"}`;
}

export async function listTaskCollection(
  p: TaskCollectionParams,
  db: Executor,
): Promise<TaskCollectionPage> {
  const columns = taskKeyColumns(p);
  const scope = taskCursorScope(p);
  const cursor = p.cursor ? parseCollectionCursor(p.cursor, scope, columns.length) : null;
  const limit = Math.min(Math.max(p.limit ?? 50, 1), 200);
  const state = taskStateExpression();
  const filtered = and(listFilter(p), p.state ? sql`(${state}) = ${p.state}` : undefined);
  const rows = await db
    .select({ row: tasks, key: keySelect(columns) })
    .from(tasks)
    .where(
      and(
        eq(tasks.tenant_id, p.tenant_id),
        filtered,
        cursor ? afterKey(columns, cursor) : undefined,
      ),
    )
    .orderBy(...keyOrder(columns))
    .limit(limit + 1)
    .offset(cursor ? 0 : Math.max(p.offset ?? 0, 0));
  const [counted] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(tasks)
    .where(and(eq(tasks.tenant_id, p.tenant_id), filtered));
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((r) => rowToTask(r.row)),
    total: Number(counted?.total ?? 0),
    next_cursor: rows.length > limit && last ? formatCollectionCursor(scope, last.key) : null,
    facets: p.facets ? await taskFacets(p, db) : null,
  };
}

async function taskFacets(p: TaskCollectionParams, db: Executor): Promise<TaskFacets> {
  const { category: _category, ...uncategorized } = p;
  const state = taskStateExpression();
  const rows = await db
    .select({ state, category: tasks.category, n: sql<number>`count(*)::int` })
    .from(tasks)
    .where(and(eq(tasks.tenant_id, p.tenant_id), listFilter(uncategorized)))
    .groupBy(sql`1`, sql`2`);
  const counts = countFacets(rows, ["state", "category"], {
    state: p.state,
    category: p.category,
  });
  return {
    state: stateFacet(counts.state, TASK_COLLECTION_STATES),
    category: counts.category,
  };
}
