export {
  embedTextsForWorkspace,
  queryEmbedder,
  type WorkspaceEmbedder,
  workspaceEmbedder,
} from "./adapters/workspace-provider.ts";
export { backfillEmbeddings } from "./backfill.ts";
export {
  cosineSimilarity,
  EMBEDDING_MODEL,
  embeddingsAvailable,
  embedTexts,
} from "./local-provider.ts";
export { importTransformersWeb, onnxRuntimeAssets } from "./local-runtime.ts";
export {
  embedQuery,
  type QueryEmbedder,
  VECTOR_MIN_COSINE,
  vectorScoreCandidates,
} from "./vector-rerank.ts";
export { localQueryReady, warmupLocalEmbeddings } from "./worker-client.ts";
