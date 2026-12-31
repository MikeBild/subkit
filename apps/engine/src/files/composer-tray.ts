import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import type { Db, Executor } from "../db/client.ts";
import {
  type ChatComposerAttachmentRow,
  chatComposerAttachments,
  files,
} from "../db/schema/index.ts";
import { composerExpiry, liveEntries, trayAdmission } from "./composer-tray-model.ts";
import type { FileRow } from "./resolver.ts";
import { findFileByContent } from "./slug.ts";

export interface TrayOwner {
  tenant_id: string;
  user_id: string;
}

export interface TrayItem {
  entry: ChatComposerAttachmentRow;
  file: FileRow;
}

export class ComposerTrayFullError extends Error {
  constructor() {
    super("composer_full");
    this.name = "ComposerTrayFullError";
  }
}

function ownedBy(owner: TrayOwner) {
  return and(
    eq(chatComposerAttachments.tenant_id, owner.tenant_id),
    eq(chatComposerAttachments.user_id, owner.user_id),
  );
}

async function dropExpired(tx: Executor, owner: TrayOwner, now: Date): Promise<void> {
  await tx
    .delete(chatComposerAttachments)
    .where(and(ownedBy(owner), lte(chatComposerAttachments.expires_at, now)));
}

/** Row locks cannot hold back a new entry, so everyone adding to one tray queues here. */
async function lockTray(tx: Executor, owner: TrayOwner): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`composer-tray:${owner.tenant_id}:${owner.user_id}`}, 0))`,
  );
}

/** Early answer before anything is stored; `stageComposerFile` decides under the lock. */
export async function composerTrayHasRoomFor(
  db: Executor,
  owner: TrayOwner,
  bytes: Uint8Array,
  now: Date,
): Promise<boolean> {
  const current = await db.select().from(chatComposerAttachments).where(ownedBy(owner));
  const live = liveEntries(current, now);
  if (trayAdmission(live) !== "full") return true;
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const known = await findFileByContent(db, owner.tenant_id, sha256);
  return trayAdmission(live, known?.id) !== "full";
}

export async function stageComposerFile(
  db: Db,
  owner: TrayOwner,
  staged: { file_id: string; slug: string },
  now: Date,
): Promise<ChatComposerAttachmentRow> {
  return db.transaction(async (tx) => {
    await lockTray(tx, owner);
    await dropExpired(tx, owner, now);
    const current = await tx
      .select()
      .from(chatComposerAttachments)
      .where(ownedBy(owner))
      .for("update");
    const admission = trayAdmission(liveEntries(current, now), staged.file_id);
    if (admission === "full") throw new ComposerTrayFullError();
    const expires_at = composerExpiry(now);
    const [row] = await tx
      .insert(chatComposerAttachments)
      .values({ ...owner, file_id: staged.file_id, slug: staged.slug, expires_at })
      .onConflictDoUpdate({
        target: [
          chatComposerAttachments.tenant_id,
          chatComposerAttachments.user_id,
          chatComposerAttachments.file_id,
        ],
        set: { expires_at, slug: staged.slug },
      })
      .returning();
    if (!row) throw new Error("composer tray row was not written");
    return row;
  });
}

export async function listComposerTray(
  db: Executor,
  owner: TrayOwner,
  now: Date,
  options: { lock?: boolean } = {},
): Promise<TrayItem[]> {
  const query = db
    .select({ entry: chatComposerAttachments, file: files })
    .from(chatComposerAttachments)
    .innerJoin(
      files,
      and(
        eq(files.tenant_id, chatComposerAttachments.tenant_id),
        eq(files.id, chatComposerAttachments.file_id),
      ),
    )
    .where(ownedBy(owner))
    .orderBy(desc(chatComposerAttachments.created_at), asc(chatComposerAttachments.id));
  const rows = options.lock
    ? await query.for("update", { of: chatComposerAttachments })
    : await query;
  return rows.filter(
    (row) => row.file.deleted_at === null && row.entry.expires_at.getTime() > now.getTime(),
  );
}

export async function removeComposerFile(
  db: Executor,
  owner: TrayOwner,
  id: string,
): Promise<ChatComposerAttachmentRow | null> {
  const [row] = await db
    .delete(chatComposerAttachments)
    .where(and(ownedBy(owner), eq(chatComposerAttachments.id, id)))
    .returning();
  return row ?? null;
}

export async function removeComposerFiles(
  db: Executor,
  owner: TrayOwner,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length === 0) return [];
  const removed = await db
    .delete(chatComposerAttachments)
    .where(and(ownedBy(owner), inArray(chatComposerAttachments.id, [...ids])))
    .returning({ id: chatComposerAttachments.id });
  return removed.map((row) => row.id);
}
