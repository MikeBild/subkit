import { and, eq, isNull, notExists, type SQL, sql } from "drizzle-orm";
import { AuditAction, auditAwait } from "../audit/index.ts";
import { lockCatalogVocabulary } from "../db/catalog-vocabulary.ts";
import type { Db } from "../db/client.ts";
import {
  chatComposerAttachments,
  fileLinks,
  files,
  intakeItems,
  knowledgeSources,
  packageInstalls,
} from "../db/schema/index.ts";
import { retryTransient } from "../db/transient.ts";
import type { PersistInlineUploadResult } from "./persist-inline-upload.ts";
import { removeStoredFile } from "./remove-stored-file.ts";
import type { FileRow } from "./resolver.ts";

const REASON = "refused_upload";

/** Another request can take up the same content between the store and its refusal. */
function isUnused(): SQL | undefined {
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

async function deleteAgain(db: Db, previous: FileRow): Promise<void> {
  await retryTransient(() =>
    db.transaction(async (tx) => {
      await lockCatalogVocabulary(tx, previous.tenant_id);
      const where = and(
        eq(files.tenant_id, previous.tenant_id),
        eq(files.id, previous.id),
        isNull(files.deleted_at),
      );
      // Lock first: a rival's reference is only visible to a statement that starts after its commit.
      await tx.select({ id: files.id }).from(files).where(where).for("update");
      const deleted = await tx
        .update(files)
        .set({
          deleted_at: previous.deleted_at,
          slug: previous.slug,
          updated_at: previous.updated_at,
        })
        .where(and(where, isUnused()))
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
          metadata: { file_id: previous.id, reason: REASON },
        },
        tx,
      );
    }),
  );
}

/** Takes back what storing a refused upload changed; a file that was already there stays. */
export async function undoRefusedUpload(
  db: Db,
  stored: Pick<PersistInlineUploadResult, "row" | "dedup" | "revived_from">,
): Promise<void> {
  if (stored.revived_from) return deleteAgain(db, stored.revived_from);
  if (stored.dedup) return;
  await removeStoredFile(db, stored.row.tenant_id, stored.row.id, isUnused(), REASON);
}
