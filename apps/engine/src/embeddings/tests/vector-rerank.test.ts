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

test("shared query embedding retains cold local and remote semantic results", async () => {
  const { queryEmbedder } = await import("../adapters/workspace-provider.ts");
  const { EMBEDDING_MODEL } = await import("../local-provider.ts");
  const { embedQuery } = await import("../vector-rerank.ts");
  for (const model of [EMBEDDING_MODEL, "connection:configured-provider"]) {
    const workspace = {
      model,
      cacheKey: "tenant",
      available: async () => true,
      embed: async (texts: string[]) => texts.map(() => [0, 1]),
    };
    expect(await embedQuery("payment", queryEmbedder(workspace))).toEqual([0, 1]);
  }
});
