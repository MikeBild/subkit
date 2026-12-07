import { type AnyColumn, and, asc, desc, or, type SQL, sql } from "drizzle-orm";

export type KeyDirection = "asc" | "desc";

export type KeyCast = "timestamptz" | "uuid" | "boolean";

export interface KeyColumn {
  readonly expr: SQL | AnyColumn;
  readonly direction: KeyDirection;
  readonly cast?: KeyCast;
}

const CURSOR_VERSION = 1;
const MAX_CURSOR_LENGTH = 2048;

export class InvalidCollectionCursorError extends Error {
  constructor() {
    super("invalid cursor");
    this.name = "InvalidCollectionCursorError";
  }
}

export { INVALID_CURSOR_HINT } from "@shared/collection-states.ts";

export function formatCollectionCursor(scope: string, key: readonly string[]): string {
  return Buffer.from(JSON.stringify({ v: CURSOR_VERSION, s: scope, k: key }), "utf8").toString(
    "base64url",
  );
}

export function parseCollectionCursor(raw: string, scope: string, arity: number): string[] {
  if (raw.length === 0 || raw.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(raw))
    throw new InvalidCollectionCursorError();
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw new InvalidCollectionCursorError();
  }
  if (typeof decoded !== "object" || decoded === null) throw new InvalidCollectionCursorError();
  const { v, s, k } = decoded as { v?: unknown; s?: unknown; k?: unknown };
  if (v !== CURSOR_VERSION || s !== scope || !Array.isArray(k) || k.length !== arity)
    throw new InvalidCollectionCursorError();
  if (!k.every((part): part is string => typeof part === "string"))
    throw new InvalidCollectionCursorError();
  return k;
}

function keyText(column: KeyColumn): SQL {
  if (column.cast === "timestamptz")
    return sql`to_char(${column.expr} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  return sql`(${column.expr})::text`;
}

function keyValue(column: KeyColumn, value: string): SQL {
  if (column.cast === "timestamptz") return sql`${value}::timestamptz`;
  if (column.cast === "uuid") return sql`${value}::uuid`;
  if (column.cast === "boolean") return sql`${value}::boolean`;
  return sql`${value}`;
}

export function keySelect(columns: readonly KeyColumn[]): SQL<string[]> {
  return sql<string[]>`array[${sql.join(columns.map(keyText), sql`, `)}]::text[]`;
}

export function keyOrder(columns: readonly KeyColumn[]): SQL[] {
  return columns.map((column) =>
    column.direction === "asc" ? asc(column.expr) : desc(column.expr),
  );
}

export function afterKey(columns: readonly KeyColumn[], key: readonly string[]): SQL {
  if (columns.length === 0 || key.length !== columns.length)
    throw new InvalidCollectionCursorError();
  const branches = columns.map((column, index) => {
    const value = key[index] as string;
    const step =
      column.direction === "asc"
        ? sql`${column.expr} > ${keyValue(column, value)}`
        : sql`${column.expr} < ${keyValue(column, value)}`;
    const prefix = columns
      .slice(0, index)
      .map((earlier, j) => sql`${earlier.expr} = ${keyValue(earlier, key[j] as string)}`);
    return prefix.length === 0 ? step : (and(...prefix, step) as SQL);
  });
  return branches.length === 1 ? (branches[0] as SQL) : (or(...branches) as SQL);
}

export function afterKeyFlag(
  columns: readonly KeyColumn[],
  key: readonly string[] | null,
): SQL<boolean> {
  if (!key) return sql<boolean>`true`;
  return sql<boolean>`coalesce((${afterKey(columns, key)}), false)`;
}

export interface KeyedRow {
  readonly key: readonly string[];
  readonly after: boolean;
}

export interface CollectionWindow {
  readonly limit: number;
  readonly offset: number;
  readonly cursor: readonly string[] | null;
}

export interface CollectionPage<T> {
  readonly rows: T[];
  readonly total: number;
  readonly next_key: readonly string[] | null;
}

export function pageKeyedRows<T extends KeyedRow>(
  rows: readonly T[],
  window: CollectionWindow,
): CollectionPage<T> {
  const candidates = window.cursor ? rows.filter((row) => row.after) : rows.slice(window.offset);
  const page = candidates.slice(0, window.limit);
  const last = page.at(-1);
  return {
    rows: page,
    total: rows.length,
    next_key: candidates.length > page.length && last ? last.key : null,
  };
}
