import type { Executor } from "../../db/index.ts";
import { readAiConnectionForRuntime } from "../persistence/connections.ts";
import {
  type AiConnectionModelsResult,
  loadedOllamaContext,
  openRouterModelsUrl,
  parseConnectionModelCatalog,
  readModelList,
} from "./connection-model-response.ts";
import {
  type AiRuntimeConnection,
  aiConnectionEndpoint,
  fetchAiConnection,
} from "./connection-transport.ts";

function requestFor(connection: AiRuntimeConnection, model?: string) {
  const endpoint = aiConnectionEndpoint(connection);
  if (!endpoint) return null;
  const { dialect, headers } = endpoint;
  if (dialect === "ollama") {
    const address = endpoint.baseURL.replace(/\/v1$/, "");
    if (model) headers.set("content-type", "application/json");
    return {
      dialect,
      url: new URL(`${address}/api/${model ? "show" : "tags"}`),
      init: model ? { headers, method: "POST", body: JSON.stringify({ model }) } : { headers },
    };
  }
  return { dialect, url: new URL(`${endpoint.baseURL}/models`), init: { headers } };
}

function fetchCatalog(
  db: Executor,
  tenantId: string,
  connection: AiRuntimeConnection,
  request: NonNullable<ReturnType<typeof requestFor>>,
  fetchImpl: typeof fetch,
) {
  return fetchAiConnection(
    db,
    tenantId,
    request.url,
    { ...request.init, signal: AbortSignal.timeout(5000) },
    fetchImpl,
    connection.transport,
  );
}

export async function capabilityContext(
  db: Executor,
  tenantId: string,
  connection: AiRuntimeConnection,
  model: string,
  advertised: number | null,
) {
  if (connection.kind !== "ollama") return advertised;
  const request = requestFor(connection);
  if (!request) return null;
  try {
    const response = await fetchCatalog(
      db,
      tenantId,
      connection,
      { ...request, url: new URL("ps", request.url) },
      fetch,
    );
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    return loadedOllamaContext(await readModelList(response), model, advertised);
  } catch {
    return null;
  }
}

export async function testAiConnectionReplacementKey(
  db: Executor,
  tenantId: string,
  connection: AiRuntimeConnection,
) {
  const anonymous = requestFor({ ...connection, key: null });
  const candidate = requestFor(connection);
  if (!anonymous || !candidate) return false;
  try {
    if (candidate.dialect === "openai" && candidate.url.href === openRouterModelsUrl) {
      const response = await fetchCatalog(
        db,
        tenantId,
        connection,
        { ...candidate, url: new URL("key", candidate.url) },
        fetch,
      );
      await response.body?.cancel();
      return response.status === 200;
    }
    const unauthenticated = await fetchCatalog(db, tenantId, connection, anonymous, fetch);
    await unauthenticated.body?.cancel();
    if (![401, 403].includes(unauthenticated.status)) return false;
    const authenticated = await fetchCatalog(db, tenantId, connection, candidate, fetch);
    if (!authenticated.ok) {
      await authenticated.body?.cancel();
      return false;
    }
    return (
      parseConnectionModelCatalog(
        candidate.dialect,
        await readModelList(authenticated),
        undefined,
        candidate.url,
      ).status === "ok"
    );
  } catch {
    return false;
  }
}

export async function listAiConnectionModels(
  db: Executor,
  tenantId: string,
  id: string,
  model?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AiConnectionModelsResult> {
  try {
    const connection = await readAiConnectionForRuntime(db, tenantId, id);
    if (!connection) return { status: "missing" };
    if (connection.policyRefusal)
      return { status: "policy_refused", reason: connection.policyRefusal };
    return await fetchConnectionModelCatalog(db, tenantId, connection, model, fetchImpl);
  } catch {
    return { status: "unreachable" };
  }
}

export async function fetchConnectionModelCatalog(
  db: Executor,
  tenantId: string,
  connection: AiRuntimeConnection,
  model?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AiConnectionModelsResult> {
  try {
    const request = requestFor(connection, model);
    if (!request) return { status: "unsupported" };
    const response = await fetchCatalog(db, tenantId, connection, request, fetchImpl);
    if (!response.ok) {
      await response.body?.cancel();
      if ([401, 403].includes(response.status)) return { status: "key_rejected" };
      return {
        status:
          response.status === 404 && request.dialect === "ollama" && model
            ? "model_missing"
            : "unreachable",
      };
    }
    return parseConnectionModelCatalog(
      request.dialect,
      await readModelList(response),
      model,
      request.url,
    );
  } catch {
    return { status: "unreachable" };
  }
}
