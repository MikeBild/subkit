import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import type { Db, Executor } from "../db/client.ts";
import {
  type ChatComposerAttachmentRow,
  chatComposerAttachments,
  files,
} from "../db/schema/index.ts";
import { retryTransient } from "../db/transient.ts";
import { composerExpiry, liveEntries, trayAdmission } from "./composer-tray-model.ts";
import type { FileRow } from "./resolver.ts";
import { slugifyFilename } from "./slug.ts";

export interface TrayOwner {
  tenant_id: string;
  user_id: string;
}

export interface TrayItem {
  entry: ChatComposerAttachmentRow;
  file: FileRow;
}

export interface StagedFile extends TrayItem {
  added: boolean;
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

async function lockTray(tx: Executor, owner: TrayOwner): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`composer-tray:${owner.tenant_id}:${owner.user_id}`}, 0))`,
  );
}

export async function stageComposerFile(
  db: Db,
  owner: TrayOwner,
  provide: (tx: Db) => Promise<FileRow>,
  now: Date,
): Promise<StagedFile> {
  return retryTransient(() =>
    db.transaction(async (tx) => {
      await lockTray(tx, owner);
      const file = await provide(tx as unknown as Db);
      await dropExpired(tx, owner, now);
      const current = await tx
        .select()
        .from(chatComposerAttachments)
        .where(ownedBy(owner))
        .for("update");
      const admission = trayAdmission(liveEntries(current, now), file.id);
      if (admission === "full") throw new ComposerTrayFullError();
      const slug = file.slug ?? slugifyFilename(file.filename);
      const expires_at = composerExpiry(now);
      const [entry] = await tx
        .insert(chatComposerAttachments)
        .values({ ...owner, file_id: file.id, slug, expires_at })
        .onConflictDoUpdate({
          target: [
            chatComposerAttachments.tenant_id,
            chatComposerAttachments.user_id,
            chatComposerAttachments.file_id,
          ],
          set: { expires_at, slug },
        })
        .returning();
      if (!entry) throw new Error("composer tray row was not written");
      return { entry, file, added: admission === "add" };
    }),
  );
}

export async function listComposerTray(
  db: Executor,
  owner: TrayOwner,
  now: Date,
  options: { lock?: boolean } = {},
): Promise<TrayItem[]> {
  if (options.lock) await lockTray(db, owner);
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
