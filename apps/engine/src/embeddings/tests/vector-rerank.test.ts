import { describe, expect, test } from "bun:test";
import { cosineSimilarity } from "../local-provider.ts";
import { type QueryEmbedder, vectorScoreCandidates } from "../vector-rerank.ts";

const stub = (q: number[]): QueryEmbedder => ({
  available: async () => true,
  embed: async () => q,
});

describe("vectorScoreCandidates", () => {
  const candidates = [
    { item: { id: "near" }, embedding: [1, 0, 0] },
    { item: { id: "far" }, embedding: [0, 1, 0] },
    { item: { id: "noemb" }, embedding: null },
  ];

  test("ranks by cosine and drops below-floor + null-embedding candidates", async () => {
    const scored = await vectorScoreCandidates("payment", candidates, {
      embedder: stub([1, 0, 0]),
      minCosine: 0.3,
    });
    expect(scored.map((s) => s.item.id)).toEqual(["near"]);
    expect(scored[0]!.cosine).toBeCloseTo(1, 5);
  });

  test("returns [] when embeddings are unavailable", async () => {
    const offline: QueryEmbedder = { available: async () => false, embed: async () => null };
    const scored = await vectorScoreCandidates("payment", candidates, { embedder: offline });
    expect(scored).toEqual([]);
  });

  test("returns [] for an empty query", async () => {
    const scored = await vectorScoreCandidates("  ", candidates, {
      embedder: stub([1, 0, 0]),
    });
    expect(scored).toEqual([]);
  });

  test("never compares vectors with different dimensions", () => {
    expect(cosineSimilarity([1, 0], [1, 0, 0])).toBe(0);
  });
});

test("bug #1046: cold default query embedding returns immediately without loading the model", async () => {
  const { embedQuery } = await import("../vector-rerank.ts");
  expect(await embedQuery("payment")).toBeNull();
});

test("bug #1046: local workspace retrieval skips cold inference but remote routes still embed", async () => {
  const { queryEmbedder } = await import("../adapters/workspace-provider.ts");
  const { EMBEDDING_MODEL } = await import("../local-provider.ts");
  const { embedQuery } = await import("../vector-rerank.ts");
  const local = {
    model: EMBEDDING_MODEL,
    cacheKey: "tenant",
    available: async () => {
      throw new Error("query must not wait for model loading");
    },
    embed: async () => {
      throw new Error("query must not run cold inference");
    },
  };
  expect(await embedQuery("payment", queryEmbedder(local))).toBeNull();
  const remote = {
    ...local,
    model: "connection:configured-provider",
    available: async () => true,
    embed: async (texts: string[]) => texts.map(() => [0, 1]),
  };
  expect(await embedQuery("payment", queryEmbedder(remote))).toEqual([0, 1]);
});

test("bug #1046: cold local knowledge retrieval retains full-text hits without a vector scan", async () => {
  const { sql } = await import("drizzle-orm");
  const { fuseKnowledgeWithVectors } = await import("../../knowledge/search-vectors.ts");
  const { queryEmbedder } = await import("../adapters/workspace-provider.ts");
  const { EMBEDDING_MODEL } = await import("../local-provider.ts");
  const hits = [
    {
      id: "chunk",
      knowledge_source_id: "source",
      source_name: "Payments",
      source_tags: [],
      source_description: null,
      title: null,
      path: null,
      snippet: "A payment receipt",
      rank: 1,
      fetched_at: null,
    },
  ];
  const db = {
    execute: async () => {
      throw new Error("cold retrieval must not scan vectors");
    },
  } as unknown as import("../../db/client.ts").Executor;
  const embedder = queryEmbedder({
    model: EMBEDDING_MODEL,
    cacheKey: "tenant",
    available: async () => {
      throw new Error("cold model must not be loaded by retrieval");
    },
    embed: async () => {
      throw new Error("cold inference must not run");
    },
  });
  expect(
    await fuseKnowledgeWithVectors(db, { tenant_id: "tenant", query: "payment" }, hits, sql``, 10, {
      embedder,
    }),
  ).toEqual(hits);
});
