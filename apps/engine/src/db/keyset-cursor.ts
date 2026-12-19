import { type AnyColumn, type SQL, sql } from "drizzle-orm";

export const KEYSET_CURSOR_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z\|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

interface KeysetCursor {
  ts: string;
  id: string;
}

export class InvalidKeysetCursorError extends Error {
  constructor(raw: string) {
    super(`invalid cursor: ${JSON.stringify(raw)}`);
    this.name = "InvalidKeysetCursorError";
  }
}

const CURSOR_INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/;

function daysInMonth(year: number, month: number): number {
  if (month !== 2) return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return leap ? 29 : 28;
}

function isRealInstant(ts: string): boolean {
  const parts = CURSOR_INSTANT.exec(ts);
  if (!parts) return false;
  const [year, month, day, hour, minute, second] = parts.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return (
    year >= 1 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month) &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59
  );
}

/** True for a `<ts>|<uuid>` cursor whose timestamp names a real instant the database can cast. */
export function isKeysetCursor(raw: string): boolean {
  const trimmed = raw.trim();
  return KEYSET_CURSOR_PATTERN.test(trimmed) && isRealInstant(trimmed);
}

export function parseKeysetCursor(raw: string): KeysetCursor {
  const trimmed = raw.trim();
  if (!isKeysetCursor(trimmed)) throw new InvalidKeysetCursorError(raw);
  const sep = trimmed.lastIndexOf("|");
  return { ts: trimmed.slice(0, sep), id: trimmed.slice(sep + 1) };
}

export function formatKeysetCursor(cursor: KeysetCursor): string {
  return `${cursor.ts}|${cursor.id}`;
}

export function cursorTimestamp(column: AnyColumn): SQL<string> {
  return sql<string>`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

export function beforeKeyset(tsColumn: AnyColumn, idColumn: AnyColumn, cursor: KeysetCursor): SQL {
  return sql`(${tsColumn}, ${idColumn}) < (${cursor.ts}::timestamptz, ${cursor.id}::uuid)`;
}
