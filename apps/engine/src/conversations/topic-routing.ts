import { and, desc, eq, inArray } from "drizzle-orm";
import { type Executor, getDb } from "../db/client.ts";
import { conversations } from "../db/schema/conversations.ts";
import { notTaskRunConversation } from "../db/task-run-conversations.ts";
import { queryEmbedder, vectorScoreCandidates, workspaceEmbedder } from "../embeddings/index.ts";
import {
  OPEN_CONVERSATION_STATUSES,
  type OpenConversationStatus,
  openConversationsForWorkflow,
} from "./persistence/open-conversations.ts";

const TOPIC_MIN_COSINE = 0.425;

const CANDIDATE_SCAN = 30;

interface ConversationSuggestion {
  conversation_id: string;
  title: string | null;
  status: OpenConversationStatus;
  match: "same_workflow" | "topic";
  cosine: number | null;
}

export async function suggestConversationsByTopic(
  p: {
    tenant_id: string;
    owner_id: string;
    message: string;
    workflow_id?: string | undefined;
    limit?: number;
  },
  exec?: Executor,
): Promise<ConversationSuggestion[]> {
  const db = exec ?? getDb();
  const limit = Math.min(Math.max(1, p.limit ?? 3), 10);
  const sameWorkflow: ConversationSuggestion[] = p.workflow_id
    ? (
        await openConversationsForWorkflow(db, {
          tenant_id: p.tenant_id,
          owner_id: p.owner_id,
          workflow_id: p.workflow_id,
          limit,
        })
      ).map((row) => ({
        conversation_id: row.conversation_id,
        title: row.title,
        status: row.status,
        match: "same_workflow",
        cosine: null,
      }))
    : [];
  if (sameWorkflow.length >= limit) return sameWorkflow;
  const known = new Set(sameWorkflow.map((row) => row.conversation_id));
  const rows = await db
    .select({
      id: conversations.id,
      title: conversations.title,
      status: conversations.status,
      embedding: conversations.topic_embedding,
      embedding_model: conversations.topic_embedding_model,
    })
    .from(conversations)
    .where(
      and(
        eq(conversations.tenant_id, p.tenant_id),
        eq(conversations.owner_id, p.owner_id),
        inArray(conversations.status, [...OPEN_CONVERSATION_STATUSES]),
        notTaskRunConversation(),
      ),
    )
    .orderBy(desc(conversations.updated_at))
    .limit(CANDIDATE_SCAN);

  const embedder = await workspaceEmbedder(db, p.tenant_id);
  const scored = await vectorScoreCandidates(
    p.message,
    rows
      .filter((row) => row.embedding_model === embedder.model && !known.has(row.id))
      .map((r) => ({ item: r, embedding: r.embedding })),
    { minCosine: TOPIC_MIN_COSINE, embedder: queryEmbedder(embedder) },
  );
  const byTopic: ConversationSuggestion[] = scored.map((s) => ({
    conversation_id: s.item.id,
    title: s.item.title,
    status: s.item.status as OpenConversationStatus,
    match: "topic",
    cosine: s.cosine,
  }));
  return [...sameWorkflow, ...byTopic].slice(0, limit);
}
