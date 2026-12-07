import { countFacets, stateFacet } from "@shared/collection-facets.ts";
import { INTAKE_ITEM_STATES, INTAKE_LIST_MAX_LIMIT } from "@shared/collection-states.ts";
import { and, eq, ilike, inArray, or, type SQL, sql } from "drizzle-orm";
import {
  afterKey,
  type Executor,
  formatCollectionCursor,
  intakeItems,
  type KeyColumn,
  keyOrder,
  keySelect,
  parseCollectionCursor,
} from "../../db/index.ts";
import {
  INTAKE_ORIGIN_FILTER_VALUES,
  intakeItemView,
  parseIntakeCategory,
} from "../intake-rows.ts";
import type { IntakeItemOriginFilter, IntakeItemState, IntakeItemView } from "../intake-types.ts";

export {
  INTAKE_LIST_MAX_LIMIT,
  INTAKE_SOURCE_DESCRIPTION,
} from "@shared/collection-states.ts";

const INTAKE_CURSOR_SCOPE = "intake_items:updated_at:desc";

function intakeKeyColumns(): KeyColumn[] {
  return [
    { expr: intakeItems.updated_at, direction: "desc", cast: "timestamptz" },
    { expr: intakeItems.id, direction: "asc", cast: "uuid" },
  ];
}

function normalSource(source: string): string {
  return source
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
}

export function intakeSourceHost(): SQL<string | null> {
  const url = sql`(${intakeItems.original_snapshot}->>'source_url')`;
  return sql<
    string | null
  >`nullif(lower(regexp_replace(substring(${url} from '^[A-Za-z][A-Za-z0-9+.-]*://(?:[^@/?#]*@)?([^:/?#]+)'), '^www\\.', '')), '')`;
}

export interface IntakeCollectionParams {
  tenant_id: string;
  q?: string | undefined;
  category?: string | undefined;
  state?: IntakeItemState | undefined;
  origin?: IntakeItemOriginFilter | undefined;
  source?: string | undefined;
  limit?: number | undefined;
  cursor?: string | undefined;
  facets?: boolean;
}

export interface IntakeFacets {
  state: Record<"all" | IntakeItemState, number>;
  category: Record<string, number>;
  source: Record<string, number>;
}

export interface IntakeCollectionPage {
  items: IntakeItemView[];
  total: number;
  next_cursor: string | null;
  facets: IntakeFacets | null;
}

type FilterKey = "category" | "state" | "source";

function intakeConditions(p: IntakeCollectionParams, skip?: FilterKey): SQL[] {
  const conds: SQL[] = [eq(intakeItems.tenant_id, p.tenant_id)];
  if (p.category && skip !== "category")
    conds.push(eq(intakeItems.category, parseIntakeCategory(p.category)));
  if (p.state && skip !== "state") conds.push(eq(intakeItems.state, p.state));
  if (p.source && skip !== "source")
    conds.push(sql`${intakeSourceHost()} = ${normalSource(p.source)}`);
  if (p.origin)
    conds.push(
      inArray(sql<string>`${intakeItems.original_snapshot}->>'origin'`, [
        ...INTAKE_ORIGIN_FILTER_VALUES[p.origin],
      ]),
    );
  const q = p.q?.trim();
  if (q) {
    const pattern = `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
    const search = or(
      ilike(intakeItems.title, pattern),
      ilike(intakeItems.body, pattern),
      ilike(intakeItems.note, pattern),
      ilike(sql`coalesce(${intakeItems.original_snapshot}->>'source_url', '')`, pattern),
    );
    if (search) conds.push(search);
  }
  return conds;
}

export async function listIntakeCollection(
  p: IntakeCollectionParams,
  db: Executor,
): Promise<IntakeCollectionPage> {
  const columns = intakeKeyColumns();
  const cursor = p.cursor
    ? parseCollectionCursor(p.cursor, INTAKE_CURSOR_SCOPE, columns.length)
    : null;
  const conds = intakeConditions(p);
  const limit =
    p.limit === undefined && !cursor ? null : Math.min(p.limit ?? 50, INTAKE_LIST_MAX_LIMIT);
  const base = db
    .select({ row: intakeItems, key: keySelect(columns) })
    .from(intakeItems)
    .where(
      and(
        eq(intakeItems.tenant_id, p.tenant_id),
        ...conds,
        ...(cursor ? [afterKey(columns, cursor)] : []),
      ),
    )
    .orderBy(...keyOrder(columns));
  const rows = limit === null ? await base : await base.limit(limit + 1);
  const page = limit === null ? rows : rows.slice(0, limit);
  const last = page.at(-1);
  const total =
    limit === null && !cursor
      ? rows.length
      : Number(
          (
            await db
              .select({ total: sql<number>`count(*)::int` })
              .from(intakeItems)
              .where(and(eq(intakeItems.tenant_id, p.tenant_id), ...conds))
          )[0]?.total ?? 0,
        );
  return {
    items: page.map((r) => intakeItemView(r.row)),
    total,
    next_cursor:
      limit !== null && rows.length > limit && last
        ? formatCollectionCursor(INTAKE_CURSOR_SCOPE, last.key)
        : null,
    facets: p.facets ? await intakeFacets(p, db) : null,
  };
}

async function intakeFacets(p: IntakeCollectionParams, db: Executor): Promise<IntakeFacets> {
  const source = intakeSourceHost();
  const rows = await db
    .select({
      state: sql<string>`${intakeItems.state}::text`,
      category: intakeItems.category,
      source,
      n: sql<number>`count(*)::int`,
    })
    .from(intakeItems)
    .where(
      and(
        eq(intakeItems.tenant_id, p.tenant_id),
        ...intakeConditions({ ...p, category: undefined, state: undefined, source: undefined }),
      ),
    )
    .groupBy(sql`1`, sql`2`, sql`3`);
  const counts = countFacets(rows, ["state", "category", "source"], {
    state: p.state,
    category: p.category ? parseIntakeCategory(p.category) : undefined,
    source: p.source ? normalSource(p.source) : undefined,
  });
  return {
    state: stateFacet(counts.state, INTAKE_ITEM_STATES),
    category: counts.category,
    source: counts.source,
  };
}
