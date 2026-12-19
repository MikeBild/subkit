import { discoverOAuthServerInfo } from "@modelcontextprotocol/client";
import type { Actor } from "../../audit/index.ts";
import { upsertCredential } from "../../credentials/index.ts";
import type { Db } from "../../db/index.ts";
import { logger } from "../../logging/index.ts";
import type { RequestSource } from "../../observability/index.ts";
import { mcpLocalScope } from "./egress-context.ts";
import { readResourceChallenge } from "./oauth-challenge.ts";
import { makeMcpOAuthProvider } from "./oauth-provider.ts";
import { getMcpConnector, redactUpstreamDetail, updateMcpAuthConfig } from "./registry.ts";

export type OperatorClientResult =
  | { ok: true; credential_id: string; issuer: string }
  | { ok: false; reason: "not_oauth2" | "issuer_unresolved" }
  | { ok: false; reason: "issuer_unconfirmed"; issuer: string };

function sameHost(a: string, b: string): boolean {
  return URL.canParse(a) && URL.canParse(b) && new URL(a).origin === new URL(b).origin;
}

export async function saveOperatorOAuthClient(
  db: Db,
  p: {
    tenant_id: string;
    connector_id: string;
    environment: "dev" | "prod";
    client_id: string;
    client_secret: string;
    confirmed_issuer?: string | undefined;
    actor_id: string;
    actor: Actor;
    request_source: RequestSource;
  },
): Promise<OperatorClientResult> {
  const server = await getMcpConnector(db, p.tenant_id, p.connector_id);
  if (server?.auth.kind !== "oauth2") return { ok: false, reason: "not_oauth2" };
  const local_mcp = mcpLocalScope(server);
  const provider = makeMcpOAuthProvider({
    db,
    tenant_id: p.tenant_id,
    connector_id: p.connector_id,
    environment: p.environment,
    redirect_uri: server.auth.redirect_uri ?? server.url,
    state: "",
    auth: server.auth,
    interactive: false,
    request_source: p.request_source,
    ...(local_mcp ? { local_mcp } : {}),
  });
  let issuer = server.auth.issuer;
  try {
    if (!issuer) {
      const challenge = await readResourceChallenge(server.url, provider.fetch);
      const found = await discoverOAuthServerInfo(server.url, {
        fetchFn: provider.fetch,
        ...(challenge.resourceMetadataUrl
          ? { resourceMetadataUrl: challenge.resourceMetadataUrl }
          : {}),
      });
      issuer = found.authorizationServerMetadata?.issuer;
    }
  } catch (error) {
    logger.warn({
      module: "mcp_oauth",
      action: "client.issuer_unresolved",
      msg: "could not find the sign-in service for an entered OAuth client",
      tenant_id: p.tenant_id,
      connector_id: p.connector_id,
      error: redactUpstreamDetail(error instanceof Error ? error.message : String(error)),
    });
  }
  if (!issuer) return { ok: false, reason: "issuer_unresolved" };
  if (
    issuer !== server.auth.issuer &&
    issuer !== p.confirmed_issuer &&
    !sameHost(issuer, server.url)
  )
    return { ok: false, reason: "issuer_unconfirmed", issuer };
  const { auth } = server;
  const row = await db.transaction(async (tx) => {
    await updateMcpAuthConfig(
      tx,
      p.tenant_id,
      p.connector_id,
      { ...auth, client_id: p.client_id, client_id_source: "operator" },
      { actor_id: p.actor_id, request_source: p.request_source },
    );
    return upsertCredential(
      {
        tenant_id: p.tenant_id,
        connector_id: p.connector_id,
        environment: p.environment,
        mode: "oauth2_client",
        value: {
          mode: "oauth2_client",
          issuer,
          client_id: p.client_id,
          client_secret: p.client_secret,
          entered_by: "operator",
        },
        actor_id: p.actor_id,
        actor: p.actor,
        source: "http_route",
      },
      tx,
    );
  });
  return { ok: true, credential_id: row.id, issuer };
}
