import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { conversations, tenants } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { EMBEDDING_MODEL } from "../../embeddings/local-runtime.ts";
import { ensureTestConfig } from "../../test-helpers/test-config.ts";

// Control only model inference: routing, workspace selection and SQL stay real.
mock.module("../../embeddings/worker-client.ts", () => ({
  localQueryReady: async () => false,
  workerEmbeddingsAvailable: async () => true,
  workerEmbedTexts: async (texts: string[]) =>
    texts.map((text) => {
      if (text === "billing") throw new Error("Knowledge retrieval must not infer while cold");
      return text === "Continue the billing migration conversation" ? [1, 0] : [0, 1];
    }),
}));
const { suggestConversationsByTopic } = await import("../topic-routing.ts");
const { searchKnowledge } = await import("../../knowledge/search.ts");
const { createKnowledgeSource } = await import("../../knowledge/service.ts");
let fixture: TestDb;
let tenantId: string;
let matchId: string;
const ownerId = "00000000-0000-0000-0000-0000000000aa";

beforeAll(async () => {
  await ensureTestConfig();
  fixture = await createTestDb("topic_warmup");
  const [tenant, otherTenant] = await fixture.db
    .insert(tenants)
    .values([
      { slug: "topic-warmup", display_name: "Topic warmup" },
      { slug: "topic-warmup-other", display_name: "Other workspace" },
    ])
    .returning();
  tenantId = tenant!.id;
  const base = {
    tenant_id: tenantId,
    owner_id: ownerId,
    status: "active" as const,
    title: "Billing migration",
    topic_embedding: [1, 0],
    topic_embedding_model: EMBEDDING_MODEL,
  };
  const [match] = await fixture.db
    .insert(conversations)
    .values([
      base,
      { ...base, owner_id: "00000000-0000-0000-0000-0000000000bb" },
      { ...base, tenant_id: otherTenant!.id },
      { ...base, status: "abandoned" },
      { ...base, topic_embedding_model: "connection:other-model" },
    ])
    .returning();
  matchId = match!.id;
  await createKnowledgeSource(
    {
      tenant_id: tenantId,
      input: { name: "Billing guide", scope: "global" },
      upload: {
        buffer: Buffer.from("Billing migration instructions"),
        filename: "billing.txt",
        mime: "text/plain",
      },
      actor: null,
    },
    fixture.db,
  );
});
afterAll(async () => {
  await fixture?.cleanup();
});

test("bug #1046: cold topic lookup returns the exact match with owner, workspace and model isolation", async () => {
  const suggestions = await suggestConversationsByTopic(
    {
      tenant_id: tenantId,
      owner_id: ownerId,
      message: "Continue the billing migration conversation",
    },
    fixture.db,
  );
  expect(suggestions).toEqual([
    { conversation_id: matchId, title: "Billing migration", cosine: 1 },
  ]);
});

test("cold knowledge search still returns full-text results without local inference", async () => {
  const hits = await searchKnowledge({ tenant_id: tenantId, query: "billing" }, fixture.db);
  expect(hits.map((hit) => hit.source_name)).toEqual(["Billing guide"]);
});
