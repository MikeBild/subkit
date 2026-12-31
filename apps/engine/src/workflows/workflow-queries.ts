import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Executor } from "../db/client.ts";
import {
  afterKey,
  afterKeyFlag,
  formatCollectionCursor,
  keyOrder,
  keySelect,
  pageKeyedRows,
  parseCollectionCursor,
} from "../db/index.ts";
import { type ListResult, resolveWindowTotal, totalOverWindow } from "../db/list-result.ts";
import { workflows, workflowVersions } from "../db/schema/index.ts";
import {
  buildWorkflowListConds,
  countWorkflows,
  type ListWorkflowsOptions,
  resolveCatalogFilter,
  WORKFLOW_LIST_MAX_LIMIT,
} from "./catalog-view.ts";
import { loadWorkflowOperatingStates } from "./operating-status.ts";
import { workflowCursorScope, workflowKeyColumns } from "./persistence/workflow-keyset.ts";
import { loadWorkflowView, workflowViewsFromRows } from "./read-projections.ts";
import type { WorkflowView } from "./view.ts";

export interface WorkflowListPage extends ListResult<WorkflowView> {
  next_cursor: string | null;
}

export async function listWorkflows(
  tenant_id: string,
  opts: ListWorkflowsOptions = {},
  db: Executor,
): Promise<WorkflowListPage> {
  const limit = Math.min(opts.limit ?? WORKFLOW_LIST_MAX_LIMIT, WORKFLOW_LIST_MAX_LIMIT);
  const offset = opts.offset ?? 0;
  const tenantConds = buildWorkflowListConds(tenant_id, opts);
  const columns = workflowKeyColumns(opts);
  const scope = workflowCursorScope(opts);
  const cursor = opts.cursor ? parseCollectionCursor(opts.cursor, scope, columns.length) : null;
  const nextCursor = (key: readonly string[] | null) =>
    key ? formatCollectionCursor(scope, key) : null;

  const withOperatingStates = async (views: WorkflowView[]) => {
    if (!opts.include_operating_status && !opts.operating_status) return views;
    const clock = await db.execute<{ now: Date }>(sql`SELECT clock_timestamp() AS now`);
    const at = clock.rows[0]?.now;
    if (!at) throw new Error("database clock unavailable");
    const states = await loadWorkflowOperatingStates(
      db,
      tenant_id,
      views,
      opts.operating_access ?? { schedules: false, hooks: false, connectors: false },
      new Date(at),
    );
    return views.map((view) => ({
      ...view,
      operating_status: states.get(view.id)?.operating_status ?? ("unknown" as const),
      authority_environments: states.get(view.id)?.authority_environments ?? {
        dev: null,
        prod: null,
      },
    }));
  };
  const derived = await resolveCatalogFilter(tenant_id, opts, db);
  if (derived || opts.operating_status) {
    const all = await db
      .select({ row: workflows, key: keySelect(columns), after: afterKeyFlag(columns, cursor) })
      .from(workflows)
      .where(and(...tenantConds))
      .orderBy(...keyOrder(columns));
    const kept = all.filter((r) => !derived || derived.keep(r.row));
    if (opts.operating_status) {
      const views = await withOperatingStates(
        await workflowViewsFromRows(
          tenant_id,
          kept.map((r) => r.row),
          db,
        ),
      );
      const byId = new Map(views.map((view) => [view.id, view]));
      const matching = kept.flatMap((r) => {
        const view = byId.get(r.row.id);
        return view && view.operating_status === opts.operating_status ? [{ ...r, view }] : [];
      });
      const page = pageKeyedRows(matching, { limit, offset, cursor });
      return {
        rows: page.rows.map((r) => r.view),
        total: page.total,
        next_cursor: nextCursor(page.next_key),
      };
    }
    const page = pageKeyedRows(kept, { limit, offset, cursor });
    return {
      rows: await withOperatingStates(
        await workflowViewsFromRows(
          tenant_id,
          page.rows.map((r) => r.row),
          db,
        ),
      ),
      total: page.total,
      next_cursor: nextCursor(page.next_key),
    };
  }

  const rows = await db
    .select({ row: workflows, key: keySelect(columns), total: totalOverWindow() })
    .from(workflows)
    .where(and(...tenantConds, ...(cursor ? [afterKey(columns, cursor)] : [])))
    .orderBy(...keyOrder(columns))
    .limit(cursor ? limit + 1 : limit)
    .offset(cursor ? 0 : offset);
  const page = cursor ? rows.slice(0, limit) : rows;
  const total = cursor
    ? await countWorkflows(db, tenant_id, opts)
    : await resolveWindowTotal(rows, offset, () => countWorkflows(db, tenant_id, opts));
  const more = cursor ? rows.length > limit : offset + rows.length < total;
  const views = await workflowViewsFromRows(
    tenant_id,
    page.map((r) => r.row),
    db,
  );
  return {
    rows: await withOperatingStates(views),
    total,
    next_cursor: more ? nextCursor(page.at(-1)?.key ?? null) : null,
  };
}

export interface WorkflowSummary {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  category: string;
  lifecycle: "draft" | "active" | "archived";
  current_version: number | null;
  step_count: number;
}

export async function listWorkflowSummaries(
  tenant_id: string,
  opts: ListWorkflowsOptions = {},
  db: Executor,
): Promise<ListResult<WorkflowSummary>> {
  if (opts.operating_status) {
    const listed = await listWorkflows(tenant_id, opts, db);
    return {
      rows: listed.rows.map((view) => ({
        id: view.id,
        slug: view.slug,
        name: view.name,
        description: view.description,
        category: view.category,
        lifecycle: view.lifecycle,
        current_version: view.current_version,
        step_count: view.steps.length,
      })),
      total: listed.total,
    };
  }
  const limit = Math.min(opts.limit ?? WORKFLOW_LIST_MAX_LIMIT, WORKFLOW_LIST_MAX_LIMIT);
  const offset = opts.offset ?? 0;
  const tenantConds = buildWorkflowListConds(tenant_id, opts);
  const derived = await resolveCatalogFilter(tenant_id, opts, db);
  const base = db
    .select({
      id: workflows.id,
      slug: workflows.slug,
      name: workflows.name,
      description: workflows.description,
      category: workflows.category,
      lifecycle: workflows.lifecycle,
      current_version: workflowVersions.version,
      step_count: sql<number>`coalesce(jsonb_array_length(${workflowVersions.dag} -> 'steps'), 0)::int`,
      total: totalOverWindow(),
    })
    .from(workflows)
    .leftJoin(workflowVersions, eq(workflowVersions.id, workflows.current_version_id))
    .where(and(...tenantConds))
    .orderBy(desc(workflows.created_at), desc(workflows.id));

  const toSummary = (r: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    category: string;
    lifecycle: string;
    current_version: number | null;
    step_count: number;
  }): WorkflowSummary => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    category: r.category,
    lifecycle: r.lifecycle as "draft" | "active" | "archived",
    current_version: r.current_version,
    step_count: Number(r.step_count ?? 0),
  });

  if (derived) {
    const kept = (await base).filter((r) => derived.keep(r));
    return {
      rows: kept.slice(offset, offset + limit).map(toSummary),
      total: kept.length,
    };
  }

  const rows = await base.limit(limit).offset(offset);
  const total = await resolveWindowTotal(rows, offset, () => countWorkflows(db, tenant_id, opts));
  return { rows: rows.map(toSummary), total };
}

export async function getWorkflow(
  tenant_id: string,
  id: string,
  db: Executor,
): Promise<WorkflowView | null> {
  return loadWorkflowView(tenant_id, id, db);
}

export async function getWorkflowBySlug(
  tenant_id: string,
  slug: string,
  db: Executor,
): Promise<WorkflowView | null> {
  const rows = await db
    .select({ id: workflows.id })
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, tenant_id),
        eq(workflows.slug, slug),
        isNull(workflows.deleted_at),
      ),
    )
    .limit(1);
  const id = rows[0]?.id;
  if (!id) return null;
  return loadWorkflowView(tenant_id, id, db);
}
