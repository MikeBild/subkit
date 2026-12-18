import { and, eq, isNull } from "drizzle-orm";
import type { Executor } from "../../db/index.ts";
import { files } from "../../db/index.ts";

export async function replaceStoredFileName(
  db: Executor,
  params: { tenant_id: string; file_id: string; from: string; to: string },
): Promise<typeof files.$inferSelect | null> {
  const [row] = await db
    .update(files)
    .set({ filename: params.to, updated_at: new Date() })
    .where(
      and(
        eq(files.tenant_id, params.tenant_id),
        eq(files.id, params.file_id),
        eq(files.filename, params.from),
        isNull(files.deleted_at),
      ),
    )
    .returning();
  return row ?? null;
}
