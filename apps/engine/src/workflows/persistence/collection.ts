import { countFacets, stateFacet } from "@shared/collection-facets.ts";
import { and, sql } from "drizzle-orm";
import {
  afterKeyFlag,
  type Executor,
  formatCollectionCursor,
  keyOrder,
  keySelect,
  pageKeyedRows,
  parseCollectionCursor,
  workflows,
} from "../../db/index.ts";
import {
  buildWorkflowListConds,
  type ListWorkflowsOptions,
  resolveCatalogFilter,
  WORKFLOW_LIST_MAX_LIMIT,
} from "../catalog-view.ts";
import {
  WORKFLOW_COLLECTION_STATES,
  type WorkflowCollectionState,
  workflowCollectionState,
} from "../collection-state.ts";
import { listConnectorRefs } from "../connector-refs.ts";
import { loadWorkflowOperatingStates, type OperatingStatusAccess } from "../operating-status.ts";
import type { WorkflowListEntry } from "../read-model.ts";
import { workflowViewsFromRows } from "../read-projections.ts";
import { workflowCursorScope, workflowKeyColumns } from "./workflow-keyset.ts";

export interface WorkflowFacets {
  state: Record<"all" | WorkflowCollectionState, number>;
  category: Record<string, number>;
}

export interface WorkflowCollectionInput {
  readonly options: ListWorkflowsOptions;
  readonly state?: WorkflowCollectionState | undefined;
  readonly facets: boolean;
  readonly access: OperatingStatusAccess;
}

export interface WorkflowCollection {
  readonly entries: WorkflowListEntry[];
  readonly total: number;
  readonly next_cursor: string | null;
  readonly facets: WorkflowFacets | null;
}

export async function loadWorkflowCollection(
  tenant_id: string,
  input: WorkflowCollectionInput,
  db: Executor,
): Promise<WorkflowCollection> {
  const opts = input.options;
  const columns = workflowKeyColumns(opts);
  const scope = workflowCursorScope(opts);
  const cursor = opts.cursor ? parseCollectionCursor(opts.cursor, scope, columns.length) : null;
  const category = opts.category?.trim() || undefined;
  const { category: _category, ...uncategorized } = opts;
  const rows = await db
    .select({ row: workflows, key: keySelect(columns), after: afterKeyFlag(columns, cursor) })
    .from(workflows)
    .where(and(...buildWorkflowListConds(tenant_id, uncategorized)))
    .orderBy(...keyOrder(columns));
  const derived = await resolveCatalogFilter(tenant_id, opts, db);
  const kept = derived ? rows.filter((r) => derived.keep(r.row)) : rows;
  const clock = await db.execute<{ now: Date }>(sql`SELECT clock_timestamp() AS now`);
  const at = clock.rows[0]?.now;
  if (!at) throw new Error("database clock unavailable");
  const views = await workflowViewsFromRows(
    tenant_id,
    kept.map((r) => r.row),
    db,
  );
  const ids = views.map((view) => view.id);
  const { bindingFor, loadTriggerBindings, resolveEffectiveTrigger } = await import(
    "../../scheduler/index.ts"
  );
  const [states, bindings, connectorRefs] = await Promise.all([
    loadWorkflowOperatingStates(db, tenant_id, views, input.access, new Date(at)),
    loadTriggerBindings(tenant_id, ids, db),
    listConnectorRefs(tenant_id, db),
  ]);
  const viewById = new Map(views.map((view) => [view.id, view]));
  const classified = kept.flatMap((r) => {
    const view = viewById.get(r.row.id);
    if (!view) return [];
    const operating = states.get(view.id);
    const operating_status = operating?.operating_status ?? ("unknown" as const);
    if (opts.operating_status && operating_status !== opts.operating_status) return [];
    const binding = bindingFor(bindings, view.id);
    const state = workflowCollectionState(
      operating_status,
      resolveEffectiveTrigger(view.definition.trigger, binding),
    );
    const entry: WorkflowListEntry = {
      workflow: {
        ...view,
        operating_status,
        authority_environments: operating?.authority_environments ?? { dev: null, prod: null },
      },
      binding,
      connectors: connectorRefs.get(view.id) ?? [],
    };
    return [{ key: r.key, after: r.after, category: view.category, state, entry }];
  });
  const matching = classified.filter(
    (row) =>
      (category === undefined || row.category === category) &&
      (input.state === undefined || row.state === input.state),
  );
  const limit = Math.min(opts.limit ?? WORKFLOW_LIST_MAX_LIMIT, WORKFLOW_LIST_MAX_LIMIT);
  const page = pageKeyedRows(matching, { limit, offset: opts.offset ?? 0, cursor });
  return {
    entries: page.rows.map((row) => row.entry),
    total: page.total,
    next_cursor: page.next_key ? formatCollectionCursor(scope, page.next_key) : null,
    facets: input.facets ? workflowFacets(classified, category, input.state) : null,
  };
}

function workflowFacets(
  rows: ReadonlyArray<{ category: string; state: WorkflowCollectionState }>,
  category: string | undefined,
  state: WorkflowCollectionState | undefined,
): WorkflowFacets {
  const counts = countFacets(rows, ["state", "category"], { state, category });
  return {
    state: stateFacet(counts.state, WORKFLOW_COLLECTION_STATES),
    category: counts.category,
  };
}
