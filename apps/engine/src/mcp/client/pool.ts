import { createHash } from "node:crypto";
import {
  ProtocolError,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { backoffDelay } from "@shared/backoff.ts";
import { classifyMcpToolSideEffect, type SideEffect } from "@shared/index.ts";
import { z } from "zod";
import {
  recordConnectorMcpHandshakeOk,
  recordMcpExternalToolInvoked,
} from "../../audit/recorders/index.ts";
import type { AuditActorType } from "../../audit/types.ts";
import { getConfig } from "../../config/loader.ts";
import type { CredentialUseSnapshot } from "../../credentials/index.ts";
import type { DecryptedCredential } from "../../credentials/types.ts";
import type { Db } from "../../db/client.ts";
import { logger } from "../../logging/index.ts";
import type { RequestSource } from "../../observability/service-metadata.ts";
import { withMcpCredentialObserver } from "./credential-observation.ts";
import { EventsPollResult } from "./events.ts";
import {
  capManifest,
  hashManifest,
  PER_SERVER_MANIFEST_BYTE_CAP,
  type RemoteToolDescriptor,
  readRemoteTools,
  type ToolsOutsidePalette,
} from "./manifest.ts";
import {
  getMcpConnector,
  getMcpSessionBackoff,
  listConnectableMcpConnectorsForTenant,
  MCP_CREDENTIAL_ENVIRONMENT,
  type McpConnectorRow,
  McpPreflightError,
  type McpPreflightErrorCode,
  parkMcpConnectorFailure,
  recordMcpHandshakeState,
  recordMcpNegotiation,
  redactUpstreamDetail,
  UNAUTHORIZED_HANDSHAKE_MESSAGE,
} from "./registry.ts";
import {
  MCP_REQUIRED_CAPABILITY,
  MCP_WIRE_METHOD,
  performRemoteCall,
  type RemoteCall,
  remoteCallTarget,
} from "./remote-call.ts";
import { reconcileManifestHash } from "./schema-drift.ts";
import {
  type McpClientLike,
  type McpSessionFactories,
  type NegotiatedServerCapabilities,
  type OpenMcpSessionResult,
  openMcpSession,
  setMcpSessionFactoriesForTests,
} from "./session.ts";
import { invalidateOAuth2TokenForServer, isUnauthorized } from "./session-auth.ts";

const BACKOFF_BASE_MS = 5_000;
const BACKOFF_MAX_MS = 5 * 60_000;
const REMOTE_TOOL_CALL_TIMEOUT_MS = 30_000;

function remoteToolCallTimeoutMs(tenant_id: string): number {
  try {
    return getConfig(tenant_id).connectors.mcp.remote_tool_call_timeout_ms;
  } catch {
    return REMOTE_TOOL_CALL_TIMEOUT_MS;
  }
}

export type { RemoteToolDescriptor } from "./manifest.ts";
export type {
  McpClientLike,
  NegotiatedServerCapabilities,
  ServerCapabilitiesLike,
} from "./session.ts";

type McpPoolTestFactories = McpSessionFactories;

export function __setMcpPoolFactoriesForTests(f: McpPoolTestFactories | null): void {
  setMcpSessionFactoriesForTests(f);
}

interface PooledClient {
  client: McpClientLike;
  slug: string;
  connector_id: string;

  actor_id: string | null;
  tools: RemoteToolDescriptor[];
  outside_palette: ToolsOutsidePalette;
  manifest_hash: string;
  capabilities: NegotiatedServerCapabilities | null;
  server_version: Record<string, unknown> | null;
  instructions: string | null;
  last_heartbeat_at: number;
  backoff_until: number;
  consecutive_failures: number;
  active_calls: number;
  lifecycle: "pooled" | "retiring" | "closed";
}

interface TenantMcpPool {
  clients: Map<string, PooledClient>;
  backoff: Map<string, { backoff_until: number; consecutive_failures: number }>;
}

const POOL = new Map<string, TenantMcpPool>();

function tenantBucket(tenant_id: string): TenantMcpPool {
  let bucket = POOL.get(tenant_id);
  if (!bucket) {
    bucket = { clients: new Map(), backoff: new Map() };
    POOL.set(tenant_id, bucket);
  }
  return bucket;
}

function poolKey(
  row: Pick<McpConnectorRow, "id" | "auth">,
  actor_id: string | null,
  environment: "dev" | "prod",
): string {
  const actor = row.auth.kind === "enterprise_managed" ? (actor_id ?? "") : "";
  return `${row.id}\u0000${environment}\u0000${actor}`;
}

function backoffWindow(failures: number): number {
  return (
    Date.now() +
    backoffDelay(failures - 1, 1, {
      baseMs: BACKOFF_BASE_MS,
      maxMs: BACKOFF_MAX_MS,
    })
  );
}

type ConnectClientOutcome = { pooled: PooledClient } | { pooled: null; error: string };

type McpAuditActor = { actor_id: string | null; actor_type?: AuditActorType };

function publicHandshakeDetail(row: McpConnectorRow, message: string): string {
  if (row.transport === "http" && message.startsWith("Error POSTing to endpoint")) {
    return `Streamable HTTP error: ${message}`;
  }
  return message;
}

async function connectClient(
  db: Db,
  tenant_id: string,
  row: McpConnectorRow,
  environment: "dev" | "prod",
  requestSource: RequestSource,
  actor: McpAuditActor = { actor_id: null },
): Promise<ConnectClientOutcome> {
  const bucket = tenantBucket(tenant_id);
  const key = poolKey(row, actor.actor_id, environment);
  try {
    if (row.auth.kind === "enterprise_managed" && !actor.actor_id) {
      throw new McpPreflightError(
        "credential_missing",
        "enterprise-managed authorization is actor-bound and cannot open a shared MCP session",
      );
    }
    const opened = await openMcpSession(
      db,
      tenant_id,
      row,
      environment,
      requestSource,
      undefined,
      actor.actor_id,
    );
    const {
      client,
      tools,
      outside_palette,
      manifest_hash,
      capabilities,
      server_version,
      instructions,
      readNegotiatedProtocolVersion,
    } = opened;

    await reconcileManifestHash({
      db,
      tenant_id,
      connector_id: row.id,
      connector_slug: row.slug,
      observed_hash: manifest_hash,
      observed_tool_count: tools.length,
      auditCtx: { ...actor, request_source: requestSource, executor: db },
    });

    await recordMcpHandshakeState(db, row, manifest_hash);
    await recordMcpNegotiation(db, row, {
      protocol_version: readNegotiatedProtocolVersion(),
      server_capabilities: (client.getServerCapabilities?.() ?? null) as Record<
        string,
        unknown
      > | null,
    });
    await recordConnectorMcpHandshakeOk({
      tenant_id,
      ...actor,
      connector_id: row.id,
      connector_slug: row.slug,
      tool_count: tools.length,
      manifest_hash,
      request_source: requestSource,
      executor: db,
    });

    const pooled: PooledClient = {
      client,
      slug: row.slug,
      connector_id: row.id,
      actor_id: row.auth.kind === "enterprise_managed" ? actor.actor_id : null,
      tools,
      outside_palette,
      manifest_hash,
      capabilities,
      server_version,
      instructions,
      last_heartbeat_at: Date.now(),
      backoff_until: 0,
      consecutive_failures: 0,
      active_calls: 0,
      lifecycle: "pooled",
    };
    bucket.clients.set(key, pooled);
    bucket.backoff.delete(key);
    return { pooled };
  } catch (err) {
    const message =
      err instanceof UnauthorizedError
        ? UNAUTHORIZED_HANDSHAKE_MESSAGE
        : err instanceof Error
          ? err.message
          : String(err);
    const prior = bucket.backoff.get(key)?.consecutive_failures ?? 0;
    const failures = prior + 1;
    bucket.backoff.set(key, {
      consecutive_failures: failures,
      backoff_until: backoffWindow(failures),
    });
    retireClient(bucket, key);
    await parkMcpConnectorFailure(db, row, err, (n) => new Date(backoffWindow(n)));
    logger.warn({
      module: "mcp_client",
      action: "handshake.failed",
      msg: "external MCP server handshake failed; armed backoff",
      tenant_id,
      connector_id: row.id,
      connector_slug: row.slug,
      consecutive_failures: failures,
      error: message,
    });
    return {
      pooled: null,
      error: redactUpstreamDetail(publicHandshakeDetail(row, message)),
    };
  }
}

type TransientMcpProbeOutcome =
  | {
      ok: true;
      tool_count: number;
      manifest_hash: string;
      tools: RemoteToolDescriptor[];
      instructions: string | null;
    }
  | { ok: false; detail: string; preflight_error_code?: McpPreflightErrorCode };

export async function probeTransientMcpServer(p: {
  db: Db;
  tenant_id: string;
  row: McpConnectorRow;
  credential: DecryptedCredential | null;
  requestSource?: RequestSource;
}): Promise<TransientMcpProbeOutcome> {
  let opened: OpenMcpSessionResult | null = null;
  try {
    opened = await openMcpSession(
      p.db,
      p.tenant_id,
      p.row,
      p.row.environment,
      p.requestSource ?? "chat",
      p.credential,
    );
    return {
      ok: true,
      tool_count: opened.tools.length,
      manifest_hash: opened.manifest_hash,
      tools: opened.tools,
      instructions: opened.instructions,
    };
  } catch (error) {
    const message =
      error instanceof UnauthorizedError
        ? UNAUTHORIZED_HANDSHAKE_MESSAGE
        : error instanceof Error
          ? error.message
          : String(error);
    return {
      ok: false,
      detail: redactUpstreamDetail(message),
      ...(error instanceof McpPreflightError ? { preflight_error_code: error.error_code } : {}),
    };
  } finally {
    await opened?.client.close().catch(() => {});
  }
}

export interface TenantMcpToolSet {
  slug: string;
  connector_id: string;
  display_name: string;
  url: string;
  tools: RemoteToolDescriptor[];
  outside_palette: ToolsOutsidePalette;
  capabilities: NegotiatedServerCapabilities | null;
  instructions: string | null;
  server_version: Record<string, unknown> | null;
}

function toolSetOf(pooled: PooledClient, row: McpConnectorRow): TenantMcpToolSet {
  return {
    slug: pooled.slug,
    connector_id: pooled.connector_id,
    display_name: row.display_name,
    url: row.url,
    tools: pooled.tools,
    outside_palette: pooled.outside_palette,
    capabilities: pooled.capabilities,
    instructions: pooled.instructions,
    server_version: pooled.server_version,
  };
}

export async function getTenantMcpTools(
  db: Db,
  tenant_id: string,
  opts?: {
    environment?: "dev" | "prod";
    requestSource?: RequestSource;
    actor_id?: string | null;
    actor_type?: AuditActorType;
    connector_ids?: readonly string[];
  },
): Promise<TenantMcpToolSet[]> {
  const environment = opts?.environment ?? MCP_CREDENTIAL_ENVIRONMENT;
  const requestSource: RequestSource = opts?.requestSource ?? "chat";
  const bucket = tenantBucket(tenant_id);
  const only = opts?.connector_ids;
  const servers = (await listConnectableMcpConnectorsForTenant(db, tenant_id)).filter(
    (row) => !only || only.includes(row.id),
  );
  const now = Date.now();
  const out: TenantMcpToolSet[] = [];

  for (const row of servers) {
    const key = poolKey(row, opts?.actor_id ?? null, environment);
    const cached = bucket.clients.get(key);
    if (cached) {
      out.push(toolSetOf(cached, row));
      continue;
    }
    const window = bucket.backoff.get(key);
    if (window && window.backoff_until > now) continue;

    if (!window && row.auth.kind !== "enterprise_managed") {
      const persisted = await getMcpSessionBackoff(db, tenant_id, row.id);
      const until = persisted?.backoff_until?.getTime() ?? 0;
      if (until > now) {
        bucket.backoff.set(key, {
          backoff_until: until,
          consecutive_failures: persisted?.consecutive_failures ?? 1,
        });
        continue;
      }
    }

    const outcome = await connectClient(db, tenant_id, row, environment, requestSource, {
      actor_id: opts?.actor_id ?? null,
      ...(opts?.actor_type ? { actor_type: opts.actor_type } : {}),
    });
    if (outcome.pooled) out.push(toolSetOf(outcome.pooled, row));
  }
  return out;
}

type ConnectServerOutcome =
  | { ok: true; tools: TenantMcpToolSet }
  | {
      ok: false;
      reason: "not_found" | "disabled" | "handshake_failed";
      detail: string | null;
    };

export async function connectServerById(
  db: Db,
  tenant_id: string,
  connector_id: string,
  opts?: {
    environment?: "dev" | "prod";
    requestSource?: RequestSource;
    actor_id?: string | null;
    actor_type?: AuditActorType;
  },
): Promise<ConnectServerOutcome> {
  const environment = opts?.environment ?? MCP_CREDENTIAL_ENVIRONMENT;
  const requestSource: RequestSource = opts?.requestSource ?? "chat";
  const row = await getMcpConnector(db, tenant_id, connector_id);
  if (!row) return { ok: false, reason: "not_found", detail: null };
  if (!row.enabled) return { ok: false, reason: "disabled", detail: null };
  tenantBucket(tenant_id).backoff.delete(poolKey(row, opts?.actor_id ?? null, environment));
  const outcome = await connectClient(db, tenant_id, row, environment, requestSource, {
    actor_id: opts?.actor_id ?? null,
    ...(opts?.actor_type ? { actor_type: opts.actor_type } : {}),
  });
  if (!outcome.pooled) {
    return { ok: false, reason: "handshake_failed", detail: outcome.error };
  }
  return { ok: true, tools: toolSetOf(outcome.pooled, row) };
}

export interface InvokeRemoteToolInput {
  task_mode?: "allow" | "forbid";
  before_call?: (tool: RemoteToolDescriptor | null) => Promise<void>;

  prepare_call?: (
    call: RemoteCall,
    tool: RemoteToolDescriptor | null,
    filesAdvertised: boolean,
  ) => Promise<RemoteCall>;
  on_dispatch?: () => void;
  on_credential_use?: (snapshot: CredentialUseSnapshot) => Promise<void>;
  db: Db;
  tenant_id: string;
  actor_id: string | null;
  actor_type?: AuditActorType;
  connector_id: string;
  connector_slug: string;
  call: RemoteCall;
  environment?: "dev" | "prod";
  requestSource?: RequestSource;
  timeout_ms?: number;
  signal?: AbortSignal;
  onProgress?: (p: { progress: number; total?: number; message?: string }) => void;
  gate_rule?: "connector_trust" | "workspace_external_rule";
}

export interface InvokeRemoteToolResult {
  ok: boolean;
  content: unknown;
  structured_content?: unknown;
  bytes: number;
  failure: "not_connected" | "transport" | "timeout" | "remote_error" | "cancelled" | null;
  http_status?: number;
  effect: SideEffect;
  task?: {
    task_id: string;
    status: "working" | "input_required" | "completed" | "cancelled" | "failed";
    poll_interval_ms?: number;
  };
}

export function mcpCallHttpStatus(err: unknown): number | undefined {
  if (err instanceof SdkHttpError) return err.status;
  const match = err instanceof Error ? /\(HTTP (\d{3})\)/.exec(err.message) : null;
  return match ? Number(match[1]) : undefined;
}

function classifyCallFailure(
  err: unknown,
  signal: AbortSignal | undefined,
): "transport" | "timeout" | "remote_error" | "cancelled" {
  if (signal?.aborted === true) return "cancelled";
  if (err instanceof Error && err.name === "AbortError") return "cancelled";
  if (err instanceof SdkError) {
    if (err.code === SdkErrorCode.RequestTimeout) return "timeout";
    return err.code === SdkErrorCode.ConnectionClosed ? "transport" : "remote_error";
  }
  if (err instanceof ProtocolError) return "remote_error";
  return "transport";
}

function everyToolOf(pooled: PooledClient): RemoteToolDescriptor[] {
  return [...pooled.tools, ...pooled.outside_palette.over_cap];
}

export async function pooledToolDescriptors(args: {
  db: Db;
  tenant_id: string;
  connector_id: string;
  environment?: "dev" | "prod";
  requestSource?: RequestSource;
  fresh?: boolean;
  actor_id?: string | null;
}): Promise<RemoteToolDescriptor[] | null> {
  const environment = args.environment ?? MCP_CREDENTIAL_ENVIRONMENT;
  const servers = await listConnectableMcpConnectorsForTenant(args.db, args.tenant_id);
  const row = servers.find((server) => server.id === args.connector_id);
  if (!row) return null;
  const key = poolKey(row, args.actor_id ?? null, environment);
  const pooled = tenantBucket(args.tenant_id).clients.get(key);
  if (pooled && !args.fresh) return everyToolOf(pooled);
  if (pooled) {
    try {
      const { tools, outside_palette } = await readRemoteTools(
        args.tenant_id,
        pooled.slug,
        pooled.connector_id,
        pooled.client,
        pooled.capabilities?.tools !== false,
      );
      pooled.tools = tools;
      pooled.outside_palette = outside_palette;
      pooled.manifest_hash = hashManifest(tools);
      return everyToolOf(pooled);
    } catch {
      return null;
    }
  }
  const backoff = tenantBucket(args.tenant_id).backoff.get(key);
  if (backoff && backoff.backoff_until > Date.now()) return null;
  const outcome = await connectClient(
    args.db,
    args.tenant_id,
    row,
    environment,
    args.requestSource ?? "api",
    { actor_id: args.actor_id ?? null },
  );
  return outcome.pooled ? everyToolOf(outcome.pooled) : null;
}

export function invokeRemoteTool(args: InvokeRemoteToolInput): Promise<InvokeRemoteToolResult> {
  return withMcpCredentialObserver(args.on_credential_use, () => invokeRemoteToolWithContext(args));
}

type TaskRequestTarget = {
  db: Db;
  tenant_id: string;
  connector_id: string;
  task_id: string;
  actor_id?: string | null;
  environment?: "dev" | "prod";
  requestSource?: RequestSource;
  timeout_ms?: number;
};
export function getRemoteMcpTask(args: TaskRequestTarget) {
  return requestRemoteTask(args, "tasks/get");
}
export function cancelRemoteMcpTask(args: TaskRequestTarget) {
  return requestRemoteTask(args, "tasks/cancel");
}
export function updateRemoteMcpTask(args: TaskRequestTarget & { input: Record<string, unknown> }) {
  return requestRemoteTask(args, "tasks/update");
}
async function requestRemoteTask(
  args: TaskRequestTarget,
  method: "tasks/cancel" | "tasks/get" | "tasks/update",
): Promise<Record<string, unknown>> {
  const environment = args.environment ?? MCP_CREDENTIAL_ENVIRONMENT;
  if (!(await pooledToolDescriptors({ ...args, environment })))
    throw new Error("mcp connector is unavailable");
  const row = await getMcpConnector(args.db, args.tenant_id, args.connector_id);
  const pooled = row
    ? tenantBucket(args.tenant_id).clients.get(poolKey(row, args.actor_id ?? null, environment))
    : undefined;
  if (!pooled) throw new Error("mcp connector is not connected");
  if (!pooled.client.request) throw new Error("MCP extension requests unavailable");
  return z.record(z.string(), z.unknown()).parse(
    await pooled.client.request(
      {
        method,
        params: {
          taskId: args.task_id,
          ...(method === "tasks/update"
            ? {
                inputResponses: (args as TaskRequestTarget & { input: Record<string, unknown> })
                  .input,
              }
            : {}),
        },
      },
      z.record(z.string(), z.unknown()),
      {
        timeout: Math.max(
          1,
          Math.min(
            remoteToolCallTimeoutMs(args.tenant_id),
            args.timeout_ms ?? Number.POSITIVE_INFINITY,
          ),
        ),
      },
    ),
  );
}

const MCP_APP_RESOURCE_MAX_BYTES = 512 * 1024;

export async function readBoundMcpAppResource(args: {
  db: Db;
  tenant_id: string;
  connector_id: string;
  actor_id: string | null;
  tool: string;

  resource_uri?: string;
  environment?: "dev" | "prod";
  requestSource?: RequestSource;
}): Promise<{ uri: string; mime_type: string; html: string }> {
  const environment = args.environment ?? MCP_CREDENTIAL_ENVIRONMENT;
  const row = await getMcpConnector(args.db, args.tenant_id, args.connector_id);
  if (!row?.enabled) throw new Error("MCP connector is not available");
  const binding = row.app_bindings?.get(args.tool);
  if (!binding || (args.resource_uri !== undefined && binding.resource_uri !== args.resource_uri))
    throw new Error("MCP App resource is not approved for this connector tool");
  const resource_uri = binding.resource_uri;
  const tools = await pooledToolDescriptors({ ...args, environment, fresh: true });
  const tool = tools?.find((candidate) => candidate.name === args.tool);
  if (!tool || tool.app_resource_uri !== resource_uri)
    throw new Error("MCP App resource does not match the live tool declaration");
  const pooled = tenantBucket(args.tenant_id).clients.get(poolKey(row, args.actor_id, environment));
  if (!pooled) throw new Error("MCP connector is not connected");
  const response = await pooled.client.readResource(
    { uri: resource_uri },
    {
      timeout: remoteToolCallTimeoutMs(args.tenant_id),
    },
  );
  const contents = (response as { contents?: unknown }).contents;
  if (!Array.isArray(contents)) throw new Error("MCP App resource response is invalid");
  const item = contents.find(
    (entry): entry is { uri: string; mimeType?: string; text: string } =>
      Boolean(entry) &&
      typeof entry === "object" &&
      (entry as { uri?: unknown }).uri === resource_uri &&
      typeof (entry as { text?: unknown }).text === "string",
  );
  if (!item) throw new Error("MCP App resource has no text document");
  const mime_type = item.mimeType ?? "text/html";
  if (mime_type !== RESOURCE_MIME_TYPE && mime_type !== "text/html")
    throw new Error("MCP App resource has an unsupported MIME type");
  if (Buffer.byteLength(item.text, "utf8") > MCP_APP_RESOURCE_MAX_BYTES)
    throw new Error("MCP App resource exceeds size limit");
  const digest = `sha256:${createHash("sha256").update(item.text).digest("hex")}`;
  if (digest !== binding.sha256) throw new Error("MCP App resource integrity check failed");
  return { uri: resource_uri, mime_type, html: item.text };
}

export async function pollRemoteMcpEvents(args: {
  db: Db;
  tenant_id: string;
  connector_id: string;
  name: string;
  arguments: Record<string, unknown>;
  cursor: string | null;
  maxAgeMs?: number;
  maxEvents?: number;
  actor_id?: string | null;
  environment?: "dev" | "prod";
  requestSource?: RequestSource;
}): Promise<Record<string, unknown>> {
  const environment = args.environment ?? MCP_CREDENTIAL_ENVIRONMENT;
  if (!(await pooledToolDescriptors({ ...args, environment })))
    throw new Error("mcp connector is unavailable");
  const row = await getMcpConnector(args.db, args.tenant_id, args.connector_id);
  const pooled = row
    ? tenantBucket(args.tenant_id).clients.get(poolKey(row, args.actor_id ?? null, environment))
    : undefined;
  if (!pooled) throw new Error("mcp connector is not connected");
  if (!pooled.client.request) throw new Error("MCP extension requests unavailable");
  return z.record(z.string(), z.unknown()).parse(
    await pooled.client.request(
      {
        method: "events/poll",
        params: {
          name: args.name,
          arguments: args.arguments,
          cursor: args.cursor,
          ...(args.maxAgeMs === undefined ? {} : { maxAgeMs: args.maxAgeMs }),
          ...(args.maxEvents === undefined ? {} : { maxEvents: args.maxEvents }),
        },
      },
      EventsPollResult,
      { timeout: remoteToolCallTimeoutMs(args.tenant_id) },
    ),
  );
}

async function invokeRemoteToolWithContext(
  args: InvokeRemoteToolInput,
): Promise<InvokeRemoteToolResult> {
  const environment = args.environment ?? MCP_CREDENTIAL_ENVIRONMENT;
  const requestSource: RequestSource = args.requestSource ?? "chat";
  const bucket = tenantBucket(args.tenant_id);
  const servers = await listConnectableMcpConnectorsForTenant(args.db, args.tenant_id);
  const row = servers.find((s) => s.id === args.connector_id);
  let pooled = row ? bucket.clients.get(poolKey(row, args.actor_id, environment)) : undefined;
  if (!pooled) {
    if (!row) {
      return {
        ok: false,
        content: { error: "no enabled mcp connector with this id" },
        bytes: 0,
        failure: "not_connected",
        effect: callEffect(null, args.call),
      };
    }
    const outcome = await connectClient(args.db, args.tenant_id, row, environment, requestSource, {
      actor_id: args.actor_id,
      ...(args.actor_type ? { actor_type: args.actor_type } : {}),
    });
    if (!outcome.pooled) {
      return {
        ok: false,
        content: { error: `mcp connector handshake failed: ${outcome.error}` },
        bytes: 0,
        failure: "not_connected",
        effect: callEffect(null, args.call),
      };
    }
    pooled = outcome.pooled;
  }

  const required = MCP_REQUIRED_CAPABILITY[args.call.operation];
  if (pooled.capabilities && !pooled.capabilities[required]) {
    return {
      ok: false,
      content: {
        error: `mcp server declared no '${required}' capability, so it cannot serve ${MCP_WIRE_METHOD[args.call.operation]}`,
      },
      bytes: 0,
      failure: "remote_error",
      effect: callEffect(pooled, args.call),
    };
  }

  const listedTool =
    args.call.operation === "call_tool"
      ? (everyToolOf(pooled).find((tool) => tool.name === remoteCallTarget(args.call)) ?? null)
      : null;
  if (args.before_call) {
    const call = args.call;
    await args.before_call(call.operation === "call_tool" ? listedTool : null);
  }
  const preparedCall = args.prepare_call
    ? await args.prepare_call(args.call, listedTool, pooled.capabilities?.files === true)
    : args.call;

  const started = Date.now();
  let outcome: "success" | "error" | "cancelled" = "success";
  let failure: InvokeRemoteToolResult["failure"] = null;
  let httpStatus: number | undefined;
  let transportFailed = false;
  let unauthorized = false;
  let content: unknown;
  let structured_content: unknown;
  let hasStructured = false;
  let task: InvokeRemoteToolResult["task"];
  const caller = pooled;
  caller.active_calls += 1;
  try {
    args.on_dispatch?.();
    const res = await performRemoteCall(pooled.client, preparedCall, {
      timeout_ms: args.timeout_ms ?? remoteToolCallTimeoutMs(args.tenant_id),
      ...(args.task_mode ? { task_mode: args.task_mode } : {}),
      ...(args.signal ? { signal: args.signal } : {}),
      ...(args.onProgress ? { onProgress: args.onProgress } : {}),
    });
    content = res.content;
    if (res.structured_content !== undefined) {
      structured_content = res.structured_content;
      hasStructured = true;
    }
    task = res.task;
    if (res.remote_error) {
      outcome = "error";
      failure = "remote_error";
    }
    pooled.last_heartbeat_at = Date.now();
  } catch (err) {
    failure = classifyCallFailure(err, args.signal);
    httpStatus = mcpCallHttpStatus(err);
    if (httpStatus === 429 && failure === "transport") failure = "remote_error";
    outcome = failure === "cancelled" ? "cancelled" : "error";
    transportFailed = failure === "transport";
    unauthorized = transportFailed && isUnauthorized(err);
    content = { error: err instanceof Error ? err.message : String(err) };
  } finally {
    caller.active_calls -= 1;
    closeWhenIdle(caller);
  }

  const serialized = (() => {
    try {
      return JSON.stringify(hasStructured ? { content, structured_content } : content) ?? "";
    } catch {
      return "";
    }
  })();
  const rawBytes = Buffer.byteLength(serialized, "utf8");

  if (transportFailed) {
    retireClient(bucket, args.connector_id, caller);
    if (unauthorized) {
      await invalidateOAuth2TokenForServer(
        args.db,
        args.tenant_id,
        args.connector_id,
        environment,
        requestSource,
      );
    }
  }

  const advertised = advertisedSideEffect(pooled, args.call);
  await recordMcpExternalToolInvoked({
    tenant_id: args.tenant_id,
    actor_id: args.actor_id,
    ...(args.actor_type ? { actor_type: args.actor_type } : {}),
    connector_id: args.connector_id,
    connector_slug: args.connector_slug,
    remote_tool: remoteCallTarget(args.call),
    operation: MCP_WIRE_METHOD[args.call.operation],
    outcome,
    ...(advertised !== null ? { advertised_side_effect: advertised } : {}),
    structured: hasStructured,
    ...(args.gate_rule ? { gate_rule: args.gate_rule } : {}),
    duration_ms: Date.now() - started,
    byte_count: rawBytes,
    request_source: requestSource,
    executor: args.db,
  });

  return {
    ok: outcome === "success",
    content,
    ...(hasStructured ? { structured_content } : {}),
    bytes: rawBytes,
    failure,
    ...(httpStatus !== undefined ? { http_status: httpStatus } : {}),
    effect: callEffect(pooled, preparedCall),
    ...(task ? { task } : {}),
  };
}

function callEffect(pooled: PooledClient | null, call: RemoteCall): SideEffect {
  if (call.operation !== "call_tool") return "read";
  return (pooled && advertisedSideEffect(pooled, call)) ?? "write";
}

function advertisedSideEffect(pooled: PooledClient, call: RemoteCall): SideEffect | null {
  if (call.operation !== "call_tool") return null;
  const descriptor = everyToolOf(pooled).find((t) => t.name === call.tool);
  if (!descriptor?.annotations) return null;
  return classifyMcpToolSideEffect(descriptor.annotations);
}

export function evictTenant(tenant_id: string): void {
  const bucket = POOL.get(tenant_id);
  if (!bucket) return;
  for (const pooled of bucket.clients.values()) {
    void pooled.client.close().catch(() => {});
  }
  POOL.delete(tenant_id);
}

export function evictServer(tenant_id: string, connector_id: string): void {
  const bucket = POOL.get(tenant_id);
  if (!bucket) return;
  for (const [key, pooled] of bucket.clients) {
    if (pooled.connector_id !== connector_id) continue;
    bucket.clients.delete(key);
    void pooled.client.close().catch(() => {});
  }
  for (const key of bucket.backoff.keys()) {
    if (key === connector_id || key.startsWith(`${connector_id}\u0000`)) bucket.backoff.delete(key);
  }
}

function retireClient(bucket: TenantMcpPool, connector_id: string, pooled?: PooledClient): void {
  const target = pooled ?? bucket.clients.get(connector_id);
  if (!target) return;
  for (const [key, candidate] of bucket.clients) {
    if (candidate === target) bucket.clients.delete(key);
  }
  if (target.lifecycle === "pooled") target.lifecycle = "retiring";
  closeWhenIdle(target);
}

function closeWhenIdle(pooled: PooledClient): void {
  if (pooled.lifecycle !== "retiring" || pooled.active_calls > 0) return;
  pooled.lifecycle = "closed";
  void pooled.client.close().catch(() => {});
}

export function invalidateCachedManifest(tenant_id: string, connector_id: string): void {
  const bucket = POOL.get(tenant_id);
  if (!bucket) return;
  for (const [key, pooled] of bucket.clients) {
    if (pooled.connector_id === connector_id) retireClient(bucket, key, pooled);
  }
}

export function __resetMcpClientPoolForTests(): void {
  for (const bucket of POOL.values()) {
    for (const pooled of bucket.clients.values()) {
      void pooled.client.close().catch(() => {});
    }
  }
  POOL.clear();
}

export const __mcpClientInternalsForTests = {
  hashManifest,
  capManifest,
  PER_SERVER_MANIFEST_BYTE_CAP,
  REMOTE_TOOL_CALL_TIMEOUT_MS,
};
