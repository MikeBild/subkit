import { and, eq } from "drizzle-orm";
import {
  chatCardMessages,
  chatCards,
  chatWorkspaces,
  type Db,
  withTenantScope,
} from "../../db/index.ts";

export interface CardMessage {
  readonly card_id: string;
  readonly conversation_id: string;
  readonly workspace_row_id: string;
  readonly platform: string;
  readonly workspace_id: string;
  readonly thread_id: string;
  readonly message_id: string;
}

export function cardRef(card_id: string): string {
  return Buffer.from(card_id.replaceAll("-", ""), "hex").toString("base64url").slice(0, 12);
}

export async function rememberCardMessage(
  db: Db,
  row: {
    tenant_id: string;
    card_id: string;
    workspace_row_id: string;
    thread_id: string;
    message_id: string;
  },
): Promise<void> {
  await db
    .insert(chatCardMessages)
    .values({
      tenant_id: row.tenant_id,
      card_id: row.card_id,
      workspace_id: row.workspace_row_id,
      ref: cardRef(row.card_id),
      thread_id: row.thread_id,
      message_id: row.message_id,
    })
    .onConflictDoUpdate({
      target: [chatCardMessages.tenant_id, chatCardMessages.workspace_id, chatCardMessages.ref],
      set: { thread_id: row.thread_id, message_id: row.message_id },
    });
}

const columns = {
  card_id: chatCardMessages.card_id,
  conversation_id: chatCards.conversation_id,
  workspace_row_id: chatCardMessages.workspace_id,
  platform: chatWorkspaces.platform,
  workspace_id: chatWorkspaces.workspace_id,
  thread_id: chatCardMessages.thread_id,
  message_id: chatCardMessages.message_id,
};

export async function cardByRef(
  db: Db,
  key: { tenant_id: string; workspace_row_id: string; ref: string },
): Promise<CardMessage | null> {
  const [row] = await withTenantScope(db, key.tenant_id, (tx) =>
    tx
      .select(columns)
      .from(chatCardMessages)
      .innerJoin(chatCards, eq(chatCards.id, chatCardMessages.card_id))
      .innerJoin(chatWorkspaces, eq(chatWorkspaces.id, chatCardMessages.workspace_id))
      .where(
        and(
          eq(chatCardMessages.tenant_id, key.tenant_id),
          eq(chatCardMessages.workspace_id, key.workspace_row_id),
          eq(chatCardMessages.ref, key.ref),
          eq(chatCards.tenant_id, key.tenant_id),
        ),
      )
      .limit(1),
  );
  return row ?? null;
}

export async function messagesOfCard(
  db: Db,
  key: { tenant_id: string; card_id: string },
): Promise<CardMessage[]> {
  return withTenantScope(db, key.tenant_id, (tx) =>
    tx
      .select(columns)
      .from(chatCardMessages)
      .innerJoin(chatCards, eq(chatCards.id, chatCardMessages.card_id))
      .innerJoin(chatWorkspaces, eq(chatWorkspaces.id, chatCardMessages.workspace_id))
      .where(
        and(
          eq(chatCardMessages.tenant_id, key.tenant_id),
          eq(chatCardMessages.card_id, key.card_id),
          eq(chatCards.tenant_id, key.tenant_id),
        ),
      ),
  );
}
