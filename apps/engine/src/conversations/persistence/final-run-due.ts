import { and, eq, lte, sql } from "drizzle-orm";
import { conversationElicitations, type Db } from "../../db/index.ts";

export function pendingCardsPastDeadline(
  db: Db,
  p: { tenant_id: string; conversation_id: string },
) {
  return db
    .select({
      id: conversationElicitations.id,
      tool_name: conversationElicitations.tool_name,
      input: conversationElicitations.input,
    })
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, p.tenant_id),
        eq(conversationElicitations.conversation_id, p.conversation_id),
        eq(conversationElicitations.status, "pending"),
        lte(conversationElicitations.expires_at, sql`now()`),
      ),
    );
}
