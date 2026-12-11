import {
  type AiConnectionKind,
  requiresAiConnectionUrl,
  WORKSPACE_AI_PRESETS,
} from "@shared/llm-providers.ts";
import { applyGatewayHeaders, connectionPolicyRefusal, getConfig } from "../../config/index.ts";
import {
  classifyLocalTarget,
  fetchWithEgressGuard,
  isPrivateOrLoopback,
  ownTargetScope,
} from "../../connectors/index.ts";
import type { Executor } from "../../db/index.ts";
import { readEnv } from "../../env.ts";
import { getContext } from "../../logging/index.ts";
import { LlmAccessMissing } from "../errors.ts";
import type { LlmProviderKind } from "../types.ts";
import type { Dialect } from "./connection-model-response.ts";

export interface AiRuntimeConnection {
  id?: string;
  tenantId?: string;
  region?: string | null;
  kind: AiConnectionKind;
  baseUrl: string | null;
  presetId?: string | null;
  key: string | null;
  transport?: {
    proxy_url?: string;
    ca_secret?: { name: string; version: number };
    client_cert_secret?: { name: string; version: number };
    client_key_secret?: { name: string; version: number };
    ca?: string | null;
    cert?: string | null;
    key?: string | null;
  };
}

export function validateAiTransport(connection: AiRuntimeConnection): void {
  const proxy = connection.transport?.proxy_url;
  if (proxy) {
    const url = new URL(proxy);
    if (url.protocol !== "http:" && url.protocol !== "https:")
      throw new Error("AI proxy must use HTTP(S)");
    if (url.username || url.password)
      throw new Error("AI proxy credentials must be stored in Vault, not its URL");
  }
  const tls = connection.transport;
  if (
    (tls?.client_cert_secret && !tls.client_key_secret) ||
    (!tls?.client_cert_secret && tls?.client_key_secret)
  )
    throw new Error("AI mTLS requires both client certificate and key Vault references");
}

export function aiConnectionEndpoint(connection: AiRuntimeConnection) {
  validateAiTransport(connection);
  if (requiresAiConnectionUrl(connection.kind) && !connection.baseUrl) return null;
  const headers = new Headers({ accept: "application/json" });
  let base: string;
  let dialect: Dialect;
  switch (connection.kind) {
    case "openai":
    case "openai_compatible":
      base = connection.baseUrl ?? WORKSPACE_AI_PRESETS.openai.defaultBaseUrl;
      dialect = "openai";
      break;
    case "anthropic":
    case "anthropic_compatible":
      base = connection.baseUrl ?? WORKSPACE_AI_PRESETS.anthropic.defaultBaseUrl;
      dialect = "anthropic";
      headers.set("anthropic-version", "2023-06-01");
      break;
    case "ollama":
      if (!connection.baseUrl) return null;
      base = `${connection.baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "")}/v1`;
      dialect = "ollama";
      break;
    case "gemini":
      base = connection.baseUrl ?? WORKSPACE_AI_PRESETS.gemini.defaultBaseUrl;
      dialect = "gemini";
      break;
    default:
      return null;
  }
  if (connection.key) {
    if (dialect === "anthropic") headers.set("x-api-key", connection.key);
    else if (dialect === "gemini") headers.set("x-goog-api-key", connection.key);
    else headers.set("authorization", `Bearer ${connection.key}`);
  }
  if (connection.id && connection.tenantId) {
    const tenant = connection.tenantId;
    const policy = getConfig(tenant).llm;
    const refusal = connectionPolicyRefusal(policy.connection_policy, {
      id: connection.id,
      kind: connection.kind,
      base_url: connection.baseUrl,
      region: connection.region ?? null,
    });
    if (refusal) throw new LlmAccessMissing(refusal);
    const context = getContext();
    const trace = context.tenant_id === tenant ? context : {};
    applyGatewayHeaders(headers, policy.gateway_headers[connection.id] ?? {}, {
      workspace: tenant,
      cost_center: policy.cost_center,
      run_id: trace.execution_id,
      workflow: trace.workflow_id,
      user: trace.actor_id,
    });
  }
  return { baseURL: base.replace(/\/+$/, ""), headers, dialect };
}

export function fetchAiConnection(
  db: Executor,
  tenantId: string,
  url: URL,
  init: RequestInit,
  fetchImpl: typeof fetch = fetch,
  transport?: AiRuntimeConnection["transport"],
) {
  const config = getConfig();
  const localAllowed = !config.auth.hosted.enabled && config.connectors.local_servers !== "deny";
  const local = localAllowed ? ownTargetScope(url) : undefined;
  const tls =
    transport?.ca || transport?.cert || transport?.key
      ? {
          ...(transport.ca ? { ca: transport.ca } : {}),
          ...(transport.cert ? { cert: transport.cert } : {}),
          ...(transport.key ? { key: transport.key } : {}),
        }
      : undefined;
  if (tls && url.protocol !== "https:") throw new Error("AI transport credentials require HTTPS");
  const proxy = transport?.proxy_url ?? readEnv("HTTPS_PROXY") ?? readEnv("https_proxy");
  const proxyScope = localAllowed && proxy ? ownTargetScope(new URL(proxy)) : undefined;
  return fetchWithEgressGuard(
    url,
    { ...init, redirect: "error" },
    { mode: "strict", tenant_id: tenantId, exec: db, ...(local ? { local_mcp: local } : {}) },
    {
      fetchImpl,
      ...(tls ? { tls } : {}),
      ...(proxy ? { proxy_url: proxy } : {}),
      ...(proxyScope ? { proxy_scope: proxyScope } : {}),
    },
  );
}

export function isLocalModelServer(kind: AiConnectionKind | null, baseUrl: string | null): boolean {
  if (kind === "ollama") return true;
  if (!baseUrl || !URL.canParse(baseUrl)) return false;
  const url = new URL(baseUrl);
  return classifyLocalTarget(url) !== null || isPrivateOrLoopback(url.hostname);
}

export function connectionProvider(kind: AiConnectionKind): LlmProviderKind {
  switch (kind) {
    case "ollama":
    case "openai_compatible":
      return "openai";
    case "anthropic_compatible":
      return "anthropic";
    case "ai_gateway":
      return "gateway";
    default:
      return kind;
  }
}
