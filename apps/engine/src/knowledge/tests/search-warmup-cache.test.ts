import { afterEach, expect, mock, test } from "bun:test";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type { Executor } from "../../db/client.ts";
import { EMBEDDING_MODEL } from "../../embeddings/local-provider.ts";

let ready = false;
mock.module("../../embeddings/worker-client.ts", () => ({
  localQueryReady: async () => ready,
}));
const { queryEmbedder } = await import("../../embeddings/adapters/workspace-provider.ts");
mock.module("../../embeddings/adapters/workspace-provider.ts", () => ({
  queryEmbedder,
  workspaceEmbedder: async () => ({
    model: EMBEDDING_MODEL,
    cacheKey: "warmup-cache",
    available: async () => true,
    embed: async () => [[1, 0]],
  }),
}));
const { searchKnowledge, setKnowledgeSearchCachePublishHookForTests } = await import(
  "../search.ts"
);
const { searchDocs } = await import("../../docs-ingestion/service.ts");

// Keep retrieval, ranking and caching real; substitute only database rows and model execution.
const passage = {
  id: "vector-only",
  knowledge_source_id: "source",
  document_id: "document",
  source_name: "Aurora",
  source_tags: [],
  source_description: null,
  title: null,
  path: null,
  fetched_at: null,
  content: "Aurora platform overlooks the glacier",
  embedding: [1, 0],
  embedding_model: EMBEDDING_MODEL,
  ordinal: 0,
};
const dialect = new PgDialect();
const db = {
  select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ language: "en" }] }) }) }),
  execute: async (query: SQL) => {
    const { sql } = dialect.sqlToQuery(query);
    if (sql.includes("embedding IS NOT NULL") || sql.includes("kc.id IN")) {
      return { rows: [passage] };
    }
    return { rows: [] };
  },
} as unknown as Executor;

afterEach(() => {
  ready = false;
  setKnowledgeSearchCachePublishHookForTests(undefined);
});

for (const surface of ["knowledge", "docs"] as const) {
  test(`bug #1046: ${surface} repeats a cold query with vector results immediately after warmup`, async () => {
    const params = {
      tenant_id: `warmup-${surface}`,
      connector_id: "connector",
      query: "quokkaberry terminus",
    };
    const search = () =>
      surface === "knowledge" ? searchKnowledge(params, db) : searchDocs(params, db);
    expect(await search()).toEqual([]);
    ready = true;
    expect((await search()).map((hit) => hit.id)).toEqual(["vector-only"]);
    expect((await search()).map((hit) => hit.id)).toEqual(["vector-only"]);
  });
}

test("bug #1046: a cold search published after warmup cannot mask a warm result", async () => {
  const params = { tenant_id: "warmup-race", query: "quokkaberry terminus" };
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  setKnowledgeSearchCachePublishHookForTests(async () => {
    entered.resolve();
    await release.promise;
  });
  const cold = searchKnowledge(params, db);
  try {
    await entered.promise;
    ready = true;
    setKnowledgeSearchCachePublishHookForTests(undefined);
    expect((await searchKnowledge(params, db)).map((hit) => hit.id)).toEqual(["vector-only"]);
    release.resolve();
    expect(await cold).toEqual([]);
    expect((await searchKnowledge(params, db)).map((hit) => hit.id)).toEqual(["vector-only"]);
  } finally {
    release.resolve();
    await cold;
  }
});
