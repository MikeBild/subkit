import { describe, expect, test } from "bun:test";
import { loadBuiltinTemplates } from "../../connectors/templates.ts";
import { suggestConnectorTemplates } from "../connector-template-intelligence.ts";
import {
  type HybridEmbedder,
  suggestConnectorTemplatesHybrid,
  templateEmbeddingText,
} from "../connector-template-vector.ts";

const ALL = loadBuiltinTemplates();
const stripe = ALL.find((t) => t.slug === "stripe")!;
const github = ALL.find((t) => t.slug === "github")!;
const templates = [stripe, github];

function stub(mapping: Record<string, number[]>): HybridEmbedder {
  return {
    available: async () => true,
    embed: async (texts) => texts.map((t) => mapping[t] ?? [0, 0, 1]),
  };
}

describe("suggestConnectorTemplatesHybrid — fusion", () => {
  test("non-exact intent is ranked by vector similarity", async () => {
    const embedder = stub({
      "take a payment from a customer": [1, 0, 0],
      [templateEmbeddingText(stripe)]: [1, 0, 0],
      [templateEmbeddingText(github)]: [0, 1, 0],
    });
    const out = await suggestConnectorTemplatesHybrid(
      { query: "take a payment from a customer", limit: 2, templates },
      embedder,
    );
    expect(out[0]?.template.slug).toBe("stripe");
  });

  test("exact vendor match overrides the vector ranking", async () => {
    const embedder = stub({
      github: [1, 0, 0],
      [templateEmbeddingText(stripe)]: [1, 0, 0],
      [templateEmbeddingText(github)]: [0, 1, 0],
    });
    const out = await suggestConnectorTemplatesHybrid(
      { query: "github", limit: 2, templates },
      embedder,
    );
    expect(out[0]?.template.slug).toBe("github");
  });

  test("embeddings unavailable → degrades to the lexical scorer", async () => {
    const offline: HybridEmbedder = { available: async () => false, embed: async () => [] };
    const out = await suggestConnectorTemplatesHybrid(
      { query: "github", limit: 2, templates },
      offline,
    );
    const lexical = suggestConnectorTemplates({ query: "github", limit: 2, templates });
    expect(out.map((r) => r.template.slug)).toEqual(lexical.map((r) => r.template.slug));
  });

  test("keeps cached template vectors isolated by workspace", async () => {
    const query = "choose a connector";
    const first: HybridEmbedder = {
      ...stub({
        [query]: [1, 0, 0],
        [templateEmbeddingText(stripe)]: [1, 0, 0],
        [templateEmbeddingText(github)]: [0, 1, 0],
      }),
      model: "shared-model",
      cacheKey: "workspace-a",
    };
    const second: HybridEmbedder = {
      ...stub({
        [query]: [1, 0, 0],
        [templateEmbeddingText(stripe)]: [0, 1, 0],
        [templateEmbeddingText(github)]: [1, 0, 0],
      }),
      model: "shared-model",
      cacheKey: "workspace-b",
    };

    expect(
      (await suggestConnectorTemplatesHybrid({ query, limit: 2, templates }, first))[0]?.template
        .slug,
    ).toBe("stripe");
    expect(
      (await suggestConnectorTemplatesHybrid({ query, limit: 2, templates }, second))[0]?.template
        .slug,
    ).toBe("github");
  });
});


test("bug #1343: weak semantic candidates do not replace lexical fallback", async () => {
  const query = "github repositories";
  const out = await suggestConnectorTemplatesHybrid(
    { query, limit: 1, templates },
    stub({
      [query]: [1, 0, 0],
      [templateEmbeddingText(stripe)]: [0.2, 0.98, 0],
      [templateEmbeddingText(github)]: [0, 1, 0],
    }),
  );
  expect(out.map((r) => r.template.slug)).toEqual(["github"]);
});
