import { and, eq, isNull, notExists, type SQL, sql } from "drizzle-orm";
import { AuditAction, auditAwait } from "../audit/index.ts";
import { lockCatalogVocabulary } from "../db/catalog-vocabulary.ts";
import type { Db, Executor } from "../db/client.ts";
import {
  chatComposerAttachments,
  fileLinks,
  files,
  intakeItems,
  knowledgeSources,
  packageInstalls,
} from "../db/schema/index.ts";
import { retryTransient } from "../db/transient.ts";
import { getObjectStore } from "../storage/object-store.ts";
import type { PersistInlineUploadResult } from "./persist-inline-upload.ts";
import { type FileRow, storageKey } from "./resolver.ts";
import { fileVersionKeys } from "./versions.ts";

export async function removeStoredFile(
  db: Executor,
  tenantId: string,
  fileId: string,
  eligible?: SQL,
  reason = "verified_object_cleanup",
): Promise<typeof files.$inferSelect | undefined> {
  return retryTransient(() =>
    db.transaction(async (tx) => {
      await lockCatalogVocabulary(tx, tenantId);
      const ownerTenantWhere = and(eq(files.tenant_id, tenantId), eq(files.id, fileId));
      const [locked] = await tx
        .select({ id: files.id })
        .from(files)
        .where(ownerTenantWhere)
        .for("update")
        .limit(1);
      if (!locked) return undefined;
      const tenantWhere = and(ownerTenantWhere, eligible);
      const [row] = await tx.select().from(files).where(tenantWhere).limit(1);
      if (!row) return undefined;
      const store = getObjectStore();
      const keys = [...(await fileVersionKeys(tx, tenantId, row.id)), storageKey(row.storage_uri)];
      for (const key of keys) {
        await store.delete(key);
        if (await store.head(key))
          throw new Error("Object deletion could not be verified; file reservation retained");
      }
      await tx.delete(files).where(tenantWhere);
      await auditAwait(
        {
          tenant_id: tenantId,
          actor_type: "system",
          actor_id: null,
          action: AuditAction.FILE_DELETED,
          resource_type: "file",
          resource_id: row.id,
          result: "success",
          metadata: { file_id: row.id, reason },
        },
        tx,
      );
      return row;
    }),
  );
}

const REFUSED_UPLOAD_REASON = "refused_upload";

function hasNoReference(): SQL | undefined {
  return and(
    notExists(
      sql`(select 1 from ${fileLinks} where ${fileLinks.file_id}=${files.id} and ${fileLinks.tenant_id}=${files.tenant_id})`,
    ),
    notExists(
      sql`(select 1 from ${chatComposerAttachments} where ${chatComposerAttachments.file_id}=${files.id} and ${chatComposerAttachments.tenant_id}=${files.tenant_id})`,
    ),
    notExists(
      sql`(select 1 from ${knowledgeSources} where ${knowledgeSources.file_id}=${files.id} and ${knowledgeSources.tenant_id}=${files.tenant_id})`,
    ),
    notExists(
      sql`(select 1 from ${intakeItems} where ${intakeItems.attachment_file_id}=${files.id} and ${intakeItems.tenant_id}=${files.tenant_id})`,
    ),
    notExists(
      sql`(select 1 from ${packageInstalls} where ${packageInstalls.archive_file_id}=${files.id} and ${packageInstalls.tenant_id}=${files.tenant_id})`,
    ),
  );
}

async function deleteRevivedFileAgain(db: Db, previous: FileRow): Promise<void> {
  await retryTransient(() =>
    db.transaction(async (tx) => {
      await lockCatalogVocabulary(tx, previous.tenant_id);
      await tx
        .select({ id: files.id })
        .from(files)
        .where(and(eq(files.tenant_id, previous.tenant_id), eq(files.id, previous.id)))
        .for("update");
      const deleted = await tx
        .update(files)
        .set({
          deleted_at: previous.deleted_at,
          slug: previous.slug,
          updated_at: previous.updated_at,
        })
        .where(
          and(
            eq(files.tenant_id, previous.tenant_id),
            eq(files.id, previous.id),
            isNull(files.deleted_at),
            hasNoReference(),
          ),
        )
        .returning({ id: files.id });
      if (deleted.length === 0) return;
      await auditAwait(
        {
          tenant_id: previous.tenant_id,
          actor_type: "system",
          actor_id: null,
          action: AuditAction.FILE_DELETED,
          resource_type: "file",
          resource_id: previous.id,
          result: "success",
          metadata: { file_id: previous.id, reason: REFUSED_UPLOAD_REASON },
        },
        tx,
      );
    }),
  );
}

export async function undoRefusedUpload(
  db: Db,
  stored: Pick<PersistInlineUploadResult, "row" | "dedup" | "revived_from">,
): Promise<void> {
  if (stored.revived_from) return deleteRevivedFileAgain(db, stored.revived_from);
  if (stored.dedup) return;
  await removeStoredFile(
    db,
    stored.row.tenant_id,
    stored.row.id,
    hasNoReference(),
    REFUSED_UPLOAD_REASON,
  );
}
