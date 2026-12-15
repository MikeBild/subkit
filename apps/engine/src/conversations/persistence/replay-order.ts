import { type AnyColumn, type SQL, sql } from "drizzle-orm";
import { conversationMessages } from "../../db/index.ts";

export interface CompactionRow {
  id: string;
  created_at: Date;
  seq: number | null;
  content: unknown;
}

export type ReplayBoundary =
  | { kind: "row"; message_id: string }
  | { kind: "legacy"; created_at: Date };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function replayFromId(content: unknown): string | null {
  if (!content || typeof content !== "object") return null;
  const value = (content as { replay_from_id?: unknown }).replay_from_id;
  return typeof value === "string" && UUID.test(value) ? value : null;
}

export function replayBoundaryOf(row: CompactionRow): ReplayBoundary {
  const kept = replayFromId(row.content);
  if (kept) return { kind: "row", message_id: kept };
  if (row.seq !== null) return { kind: "row", message_id: row.id };
  return { kind: "legacy", created_at: row.created_at };
}

export function atOrAfterBoundary(
  createdAt: AnyColumn,
  seq: AnyColumn,
  boundary: ReplayBoundary,
): SQL {
  if (boundary.kind === "legacy") return sql`${createdAt} >= ${boundary.created_at}`;
  return sql`(${createdAt}, coalesce(${seq}, 0)) >= (
    SELECT ${conversationMessages.created_at}, coalesce(${conversationMessages.seq}, 0)
    FROM ${conversationMessages}
    WHERE ${conversationMessages.id} = ${boundary.message_id}
  )`;
}

export function eventSeqAsc(seq: AnyColumn): SQL {
  return sql`${seq} ASC NULLS FIRST`;
}

export function eventSeqDesc(seq: AnyColumn): SQL {
  return sql`${seq} DESC NULLS LAST`;
}

export function byEventOrder(
  a: { created_at: Date; seq?: number | null },
  b: { created_at: Date; seq?: number | null },
): number {
  return a.created_at.getTime() - b.created_at.getTime() || (a.seq ?? 0) - (b.seq ?? 0);
}
