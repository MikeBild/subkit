import {
  type ConnectorTemplate,
  type DriverName,
  findTemplateAliasMatches,
  loadBuiltinTemplates,
} from "../connectors/index.ts";
import type { Executor } from "../db/index.ts";
import {
  cosineSimilarity,
  EMBEDDING_MODEL,
  embeddingsAvailable,
  embedTexts,
  workspaceEmbedder,
} from "../embeddings/index.ts";
import {
  normalizeForExactMatch,
  suggestConnectorTemplates,
} from "./connector-template-intelligence.ts";

export function templateEmbeddingText(t: ConnectorTemplate): string {
  return [t.name, t.slug, t.category ?? "", t.description, ...t.aliases, ...t.keywords, ...t.tags]
    .filter((s): s is string => typeof s === "string" && s.length > 0)
    .join(". ");
}

export interface HybridEmbedder {
  model?: string;
  cacheKey?: string;
  available(): Promise<boolean>;
  embed(texts: string[]): Promise<number[][]>;
}

const localEmbedder: HybridEmbedder = {
  model: EMBEDDING_MODEL,
  cacheKey: "local",
  available: embeddingsAvailable,
  embed: embedTexts,
};

// Template descriptions give unrelated vendor tokens positive similarity (about 0.34
// with the pinned MiniLM model). Require relevance before replacing lexical results.
const TEMPLATE_MIN_COSINE = 0.35;

const templateVectorCache = new Map<string, number[]>();

async function embedTemplates(
  texts: string[],
  embedder: HybridEmbedder,
  cache: boolean,
): Promise<number[][]> {
  if (!cache) return embedder.embed(texts);
  const key = (t: string): string =>
    `${embedder.cacheKey ?? "uncached"} ${embedder.model ?? EMBEDDING_MODEL} ${t}`;
  const missing = texts.filter((t) => !templateVectorCache.has(key(t)));
  if (missing.length > 0) {
    const vecs = await embedder.embed(missing);
    if (vecs.length === missing.length) {
      for (let i = 0; i < missing.length; i++) {
        templateVectorCache.set(key(missing[i]!), vecs[i]!);
      }
    }
  }
  return texts.map((t) => templateVectorCache.get(key(t)) ?? []);
}

export async function suggestConnectorTemplatesHybrid(
  args: {
    query: string;
    limit: number;
    explicitDriver?: DriverName;
    templates?: ConnectorTemplate[];
    tenantId?: string;
    db?: Executor;
  },
  embedder: HybridEmbedder = localEmbedder,
): Promise<Array<{ template: ConnectorTemplate; score: number }>> {
  const templates = args.templates ?? loadBuiltinTemplates();
  const lexical = suggestConnectorTemplates(args);

  const activeEmbedder =
    args.tenantId && args.db && embedder === localEmbedder
      ? await workspaceEmbedder(args.db, args.tenantId)
      : embedder;
  if (!(await activeEmbedder.available())) return lexical.slice(0, args.limit);

  const nq = normalizeForExactMatch(args.query);
  const top = lexical[0]?.template;
  const exact =
    !!top &&
    (top.slug === nq ||
      normalizeForExactMatch(top.name) === nq ||
      findTemplateAliasMatches(top, nq));
  if (exact) return lexical.slice(0, args.limit);

  const [qVec] = await activeEmbedder.embed([args.query]);
  if (!qVec) return lexical.slice(0, args.limit);
  const tplVecs = await embedTemplates(
    templates.map(templateEmbeddingText),
    activeEmbedder,
    activeEmbedder.cacheKey !== undefined,
  );
  const ranked = templates
    .map((t, i) => ({ template: t, score: cosineSimilarity(qVec, tplVecs[i] ?? []) }))
    .filter((r) => r.score >= TEMPLATE_MIN_COSINE)
    .sort((a, b) => b.score - a.score)
    .slice(0, args.limit);
  return ranked.length > 0 ? ranked : lexical.slice(0, args.limit);
}
