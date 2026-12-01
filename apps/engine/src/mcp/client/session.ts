import type { lookup as dnsLookup } from "node:dns/promises";
import type { OAuthClientProvider, Transport } from "@modelcontextprotocol/client";
import {
  Client,
  SSEClientTransport,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { assertEgressAllowed, assertEgressAllowedResolved } from "../../connectors/egress-guard.ts";
import { getDriverFetch, guardedFetch } from "../../connectors/index.ts";
import type { CredentialUseSnapshot, DecryptedCredential } from "../../credentials/index.ts";
import { getCredentialForConnector } from "../../credentials/service.ts";
import type { Db } from "../../db/client.ts";
import { logger } from "../../logging/index.ts";
import type { RequestSource } from "../../observability/service-metadata.ts";
import { observeMcpCredential, withMcpCredentialObserver } from "./credential-observation.ts";
import { mcpEgressContext } from "./egress-context.ts";
import {
  capManifest,
  hashManifest,
  listAllRemoteTools,
  parseRemoteManifest,
  type RemoteToolDescriptor,
} from "./manifest.ts";
import {
  CLIENT_CAPABILITIES,
  captureNegotiatedProtocolVersion,
  negotiatedCapabilities,
} from "./negotiation.ts";
import { type McpConnectorRow, McpPreflightError } from "./registry.ts";
import type { RemoteCallClient } from "./remote-call.ts";
import {
  fetchWithMcpOAuth,
  mcpOAuthCredentialSnapshot,
  resolveAuthMaterial,
  resolveAuthProvider,
  resolveStaticAuthHeaders,
} from "./session-auth.ts";
import {
  assertStdioAllowed,
  assertStdioConfirmed,
  connectStdioClient,
  startStdioTransport,
  stdioRowOf,
  stdioSecretEnv,
} from "./stdio-supervisor.ts";
import { receiveTaskHandles } from "./task-transport.ts";

export interface McpClientLike extends RemoteCallClient {
  request?(
    request: { method: string; params?: unknown },
    resultSchema: unknown,
    options?: { timeout?: number },
  ): Promise<unknown>;
  connect(transport: Transport): Promise<void>;
  listTools(params?: { cursor?: string }): Promise<{
    tools: unknown[];
    nextCursor?: string | undefined;
  }>;
  close(): Promise<void>;
  getServerCapabilities?(): ServerCapabilitiesLike | undefined;
  getServerVersion?(): Record<string, unknown> | undefined;
  getInstructions?(): string | undefined;
}

export interface DiscoveredMcpSkillPackage {
  uri: string;
  skill_md: string;
  resources: Array<{ path: string; media_type: string; content_base64: string }>;
}

function skillResourcePath(skillUri: string, uri: string): string | null {
  try {
    const root = new URL(skillUri);
    const resolved = new URL(uri, root);
    const base = root.pathname.slice(0, root.pathname.lastIndexOf("/") + 1);
    if (
      resolved.protocol !== root.protocol ||
      resolved.host !== root.host ||
      !resolved.pathname.startsWith(base)
    )
      return null;
    const path = decodeURIComponent(resolved.pathname.slice(base.length));
    return /^(references|assets)\/.+/.test(path) ? path : null;
  } catch {
    return null;
  }
}

export async function discoverMcpSkills(
  client: McpClientLike,
): Promise<DiscoveredMcpSkillPackage[]> {
  const MAX_SKILLS = 50;
  const MAX_RESOURCES_PER_SKILL = 64;
  const MAX_SKILL_BYTES = 512 * 1024;
  const MAX_RESOURCE_BYTES = 1024 * 1024;
  const MAX_PACKAGE_BYTES = 4 * 1024 * 1024;
  const skills = new SkillsClient(client as Client, { skipInvalid: true });
  if (!skills.supported) return [];
  const listed = await skills.list();
  if (listed.skills.length > MAX_SKILLS) throw new Error("MCP skills list exceeds import limit");
  const packages: DiscoveredMcpSkillPackage[] = [];
  for (const listedSkill of listed.skills) {
    const { skill } = await skills.get(listedSkill.uri);
    if (!Array.isArray(skill.resources))
      throw new Error(`MCP skill ${skill.uri} is dynamic and cannot be imported`);
    if (skill.resources.length > MAX_RESOURCES_PER_SKILL + 1)
      throw new Error(`MCP skill ${skill.uri} has too many resources`);
    let declaredBytes = 0;
    for (const resource of skill.resources) {
      const bound = resource.uri === skill.uri ? MAX_SKILL_BYTES : MAX_RESOURCE_BYTES;
      if (resource.size > bound)
        throw new Error(`MCP skill ${skill.uri} declares an oversized file`);
      declaredBytes += resource.size;
    }
    if (declaredBytes > MAX_PACKAGE_BYTES)
      throw new Error(`MCP skill ${skill.uri} package exceeds size limit`);
    const skillFile = await skills.read(skill);
    if (!skillFile.text) throw new Error(`MCP skill ${skill.uri} has no readable SKILL.md`);
    if (Buffer.byteLength(skillFile.text, "utf8") > MAX_SKILL_BYTES)
      throw new Error(`MCP skill ${skill.uri} exceeds SKILL.md size limit`);
    const resources: DiscoveredMcpSkillPackage["resources"] = [];
    const paths = new Set<string>();
    let packageBytes = Buffer.byteLength(skillFile.text, "utf8");
    for (const resource of skill.resources) {
      if (resource.uri === skill.uri) continue;
      const path = skillResourcePath(skill.uri, resource.uri);
      if (!path) throw new Error(`MCP skill ${skill.uri} has an invalid static resource URI`);
      if (paths.has(path)) throw new Error(`MCP skill ${skill.uri} has duplicate resource paths`);
      paths.add(path);
      const file = await skills.read(skill, resource.uri);
      if (file.bytes.byteLength > MAX_RESOURCE_BYTES)
        throw new Error(`MCP skill ${skill.uri} resource ${path} exceeds size limit`);
      packageBytes += file.bytes.byteLength;
      if (packageBytes > MAX_PACKAGE_BYTES)
        throw new Error(`MCP skill ${skill.uri} package exceeds size limit`);
      resources.push({
        path,
        media_type: file.mimeType ?? "application/octet-stream",
        content_base64: Buffer.from(file.bytes).toString("base64"),
      });
    }
    packages.push({ uri: skill.uri, skill_md: skillFile.text, resources });
  }
  return packages;
}

export interface ServerCapabilitiesLike {
  tools?: unknown;
  resources?: unknown;
  prompts?: unknown;
  extensions?: Record<string, unknown> | undefined;
  [key: string]: unknown;
}

export interface NegotiatedServerCapabilities {
  tools: boolean;
  resources: boolean;
  prompts: boolean;
  skills?: boolean;
  files?: boolean;
  tasks?: boolean;
}

type DnsLookup = typeof dnsLookup;

export interface McpSessionFactories {
  makeClient?: (row: McpConnectorRow) => McpClientLike;
  makeTransport?: (row: McpConnectorRow, headers: Record<string, string>) => Transport;
  lookupDns?: DnsLookup;
}

let testFactories: McpSessionFactories | null = null;

export function setMcpSessionFactoriesForTests(factories: McpSessionFactories | null): void {
  testFactories = factories;
}

export function mcpRequestHeaders(auth: Record<string, string>): Record<string, string> {
  return { ...auth, "accept-encoding": "identity" };
}

function buildTransport(
  db: Db,
  tenant_id: string,
  row: McpConnectorRow,
  headers: Record<string, string>,
  authProvider?: OAuthClientProvider,
  snapshot?: CredentialUseSnapshot | null,
  environment: "dev" | "prod" = "prod",
): StreamableHTTPClientTransport | SSEClientTransport {
  const url = new URL(row.url);
  const egress = mcpEgressContext(tenant_id, db, row);
  if (!egress.local_mcp) assertEgressAllowed(url, egress);
  const safeFetch = guardedFetch(egress, getDriverFetch());
  const requestHeaders = mcpRequestHeaders(headers);
  const requestInit: RequestInit = { headers: requestHeaders };
  const observedFetch = async (
    target: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ) => {
    const authorization = new Headers(init?.headers).get("authorization");
    const actual = authProvider
      ? await mcpOAuthCredentialSnapshot(
          authProvider,
          authorization?.replace(/^Bearer /i, "") ?? "",
        )
      : (snapshot ?? null);
    const used = actual ?? {
      connector_id: row.id,
      environment,
      credential_id: null,
      credential_generation: null,
      connection_id: null,
      access_token_version: null,
      identity: null,
    };
    await observeMcpCredential(used);
    return authProvider
      ? fetchWithMcpOAuth(authProvider, target, init, egress)
      : safeFetch(target, init);
  };
  switch (row.transport) {
    case "http":
      return new StreamableHTTPClientTransport(url, {
        requestInit,
        fetch: observedFetch,
        ...(authProvider ? { authProvider } : {}),
      });
    case "sse":
      return new SSEClientTransport(url, {
        requestInit,
        fetch: observedFetch,
        ...(authProvider ? { authProvider } : {}),
        eventSourceInit: {
          fetch: observedFetch,
        },
      });
    case "stdio":
      throw new McpPreflightError(
        "mcp_transport_unsupported",
        "stdio MCP servers are started by the stdio supervisor, not over a network transport",
      );
    default: {
      const exhaustive: never = row.transport;
      throw new McpPreflightError(
        "mcp_transport_unsupported",
        `unknown transport: ${String(exhaustive)}`,
      );
    }
  }
}

export interface OpenMcpSessionResult {
  client: McpClientLike;
  tools: RemoteToolDescriptor[];
  manifest_hash: string;
  capabilities: NegotiatedServerCapabilities | null;
  server_version: Record<string, unknown> | null;
  instructions: string | null;
  readNegotiatedProtocolVersion: () => string | null;
}

export function openMcpSession(
  ...args: Parameters<typeof openMcpSessionWithContext>
): Promise<OpenMcpSessionResult> {
  return withMcpCredentialObserver(undefined, () => openMcpSessionWithContext(...args));
}

async function openRemoteTransport(
  db: Db,
  tenant_id: string,
  row: McpConnectorRow,
  environment: "dev" | "prod",
  requestSource: RequestSource,
  credentialOverride?: DecryptedCredential | null,
  actor_id: string | null = null,
): Promise<Transport> {
  const auth = row.auth;
  const material =
    credentialOverride !== undefined
      ? { headers: resolveStaticAuthHeaders(auth, credentialOverride), snapshot: null }
      : await resolveAuthMaterial(db, tenant_id, row.id, auth, environment);
  const headers = material.headers;
  const authProvider: OAuthClientProvider | undefined =
    credentialOverride !== undefined
      ? undefined
      : await resolveAuthProvider(db, tenant_id, row, auth, environment, requestSource, actor_id);

  await assertEgressAllowedResolved(
    new URL(row.url),
    mcpEgressContext(tenant_id, db, row),
    testFactories?.lookupDns ? { lookupImpl: testFactories.lookupDns } : {},
  );
  return (
    testFactories?.makeTransport?.(row, headers) ??
    buildTransport(db, tenant_id, row, headers, authProvider, material.snapshot, environment)
  );
}

async function openStdioTransport(
  db: Db,
  tenant_id: string,
  row: McpConnectorRow,
  environment: "dev" | "prod",
  credentialOverride?: DecryptedCredential | null,
): Promise<Transport> {
  const stdio = stdioRowOf(row);
  await assertStdioAllowed(tenant_id, db);
  assertStdioConfirmed(stdio);
  const credential =
    stdio.env_secret_names.length === 0
      ? null
      : credentialOverride !== undefined
        ? credentialOverride
        : ((await getCredentialForConnector(tenant_id, row.id, environment, db))?.value ?? null);
  return startStdioTransport({
    tenant_id,
    connector_id: row.id,
    connector_slug: row.slug,
    environment,
    stdio,
    secret_env: stdioSecretEnv(stdio, credential),
  });
}

async function openMcpSessionWithContext(
  db: Db,
  tenant_id: string,
  row: McpConnectorRow,
  environment: "dev" | "prod",
  requestSource: RequestSource,
  credentialOverride?: DecryptedCredential | null,
  actor_id: string | null = null,
): Promise<OpenMcpSessionResult> {
  const transport =
    row.transport === "stdio"
      ? await openStdioTransport(db, tenant_id, row, environment, credentialOverride)
      : await openRemoteTransport(
          db,
          tenant_id,
          row,
          environment,
          requestSource,
          credentialOverride,
          actor_id,
        );
  const readNegotiatedProtocolVersion = captureNegotiatedProtocolVersion(transport as Transport);
  const client: McpClientLike =
    testFactories?.makeClient?.(row) ??
    new Client(
      { name: "subkit-mcp-client", version: "1" },
      { capabilities: CLIENT_CAPABILITIES, versionNegotiation: { mode: "auto" } },
    );
  try {
    await connectStdioClient(client, transport as Transport);
    receiveTaskHandles(transport as Transport);
    const capabilities = negotiatedCapabilities(client);
    const server_version = client.getServerVersion?.() ?? null;
    const instructions = client.getInstructions?.() ?? null;
    const raw =
      capabilities && !capabilities.tools
        ? []
        : await listAllRemoteTools(tenant_id, row.slug, row.id, client);
    const parsed = parseRemoteManifest(raw);
    if (parsed.rejected.length > 0) {
      logger.warn({
        module: "mcp_client",
        action: "manifest.tools_rejected",
        msg: "external MCP server advertised tools that could not be admitted; they are absent from the palette",
        tenant_id,
        connector_id: row.id,
        connector_slug: row.slug,
        rejected_count: parsed.rejected.length,
        rejected: parsed.rejected,
      });
    }
    const tools = capManifest(tenant_id, row.slug, row.id, parsed.tools);
    return {
      client,
      tools,
      manifest_hash: hashManifest(tools),
      capabilities,
      server_version,
      instructions,
      readNegotiatedProtocolVersion,
    };
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
}
