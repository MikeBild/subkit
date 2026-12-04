import { createHash } from "node:crypto";
import { embedMany } from "ai";
import { getConfig } from "../../config/index.ts";
import type { Executor } from "../../db/index.ts";
import { EMBEDDING_MODEL, embeddingsAvailable, embedTexts } from "../local-provider.ts";
import { localQueryReady } from "../worker-client.ts";

export interface WorkspaceEmbedder {
  model: string;
  cacheKey: string;
  available(): Promise<boolean>;
  embed(texts: string[]): Promise<number[][]>;
}

export function queryEmbedder(workspace: WorkspaceEmbedder) {
  return {
    available: workspace.model === EMBEDDING_MODEL ? localQueryReady : workspace.available,
    embed: async (text: string) => (await workspace.embed([text]))[0] ?? null,
  };
}

function namedConnectionRequired(tenantId: string): boolean {
  const policy = getConfig(tenantId).llm.connection_policy;
  return policy.gateway_id !== undefined || policy.allowlist !== undefined;
}

export async function workspaceEmbedder(
  db: Executor,
  tenantId: string,
): Promise<WorkspaceEmbedder> {
  const { LlmAccessMissing, readAiConnectionForRuntime, connectionModel, namedModelRoute } =
    await import("../../llm/index.ts");
  const route = await namedModelRoute(db, tenantId, "embeddings");
  const target = route?.targets?.[0];
  if (!target?.connection_id) {
    if (namedConnectionRequired(tenantId))
      throw new LlmAccessMissing(
        "This workspace requires an allowed AI connection for embeddings.",
      );
    return {
      model: EMBEDDING_MODEL,
      cacheKey: tenantId,
      available: embeddingsAvailable,
      embed: embedTexts,
    };
  }

  const connection = await readAiConnectionForRuntime(db, tenantId, target.connection_id);
  if (!connection)
    throw new LlmAccessMissing("The assigned embedding connection is no longer available.");
  if (connection.policyRefusal) throw new LlmAccessMissing(connection.policyRefusal);
  const models = connectionModel(db, tenantId, connection, target.model);
  if (!models?.embedding)
    throw new LlmAccessMissing("The assigned AI connection does not support embeddings.");

  return {
    model:
      "connection:" +
      createHash("sha256")
        .update(JSON.stringify([connection.id, connection.kind, connection.baseUrl, target.model]))
        .digest("hex"),
    cacheKey: tenantId,
    available: async () => true,
    embed: async (texts) => {
      if (texts.length === 0) return [];
      const result = await embedMany({ model: models.embedding!, values: texts, maxRetries: 0 });
      return result.embeddings.map((embedding) => [...embedding]);
    },
  };
}

export async function embedTextsForWorkspace(
  db: Executor,
  tenantId: string,
  texts: string[],
): Promise<(number[] | null)[]> {
  return (await workspaceEmbedder(db, tenantId)).embed(texts);
}
