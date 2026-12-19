import { z } from "@hono/zod-openapi";
import { actorOf } from "../../audit/actor.ts";
import { AuditAction } from "../../audit/types.ts";
import { computeConnectorScopeDiff } from "../../connectors/oauth-scope-diff.ts";
import { completeConnectorReauthorization } from "../../connectors/reauth.ts";
import { getConnector, updateConnector } from "../../connectors/service.ts";
import { getConnection } from "../../credentials/connections/service.ts";
import type { CredentialPlaintext } from "../../credentials/credential-value.ts";
import { VerifiedProviderIdentitySchema } from "../../credentials/provider-identity.ts";
import { describeCredentialForConnector, upsertCredential } from "../../credentials/service.ts";
import { parseSignedJwtConfig, validateSignedJwtPrivateKey } from "../../credentials/signed-jwt.ts";
import { credentialServesAuthType, type DecryptedCredential } from "../../credentials/types.ts";
import { saveOperatorOAuthClient } from "../../mcp/public/operator-client.ts";
import { IdParam } from "../common-schemas.ts";
import { ConnectionSummarySchema } from "../connection-schemas.ts";
import { defineOperation, isRejection, type Rejection, reject } from "./index.ts";

export const CredentialBody = z
  .object({
    mode: z.enum([
      "none",
      "header",
      "query",
      "bearer",
      "basic",
      "aws_sigv4",
      "signed_jwt",
      "enterprise_idp",
      "connection",
      "oauth2_client",
    ]),
    connection_id: z.string().uuid().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    query: z.record(z.string(), z.string()).optional(),
    token: z.string().optional(),
    username: z.string().optional(),
    password: z.string().optional(),
    access_key_id: z.string().optional(),
    secret_access_key: z.string().optional(),
    session_token: z.string().optional(),
    private_key: z
      .string()
      .min(1)
      .max(16384)
      .optional()
      .describe("PKCS#8 PEM private key for signed_jwt. Secret; never returned."),
    issuer: z
      .string()
      .url()
      .optional()
      .describe(
        "enterprise_idp: the identity provider. oauth2_client: the sign-in service you confirm as the recipient of the client secret.",
      ),
    id_token: z.string().min(1).optional(),
    expires_at: z.iso.datetime({ offset: true }).optional(),
    client_id: z.string().min(1).optional(),
    client_secret: z.string().min(1).optional(),
  })
  .openapi("CredentialBody");

export type StaticCredentialValue = Extract<
  CredentialPlaintext & DecryptedCredential,
  {
    mode:
      | "none"
      | "header"
      | "query"
      | "bearer"
      | "basic"
      | "aws_sigv4"
      | "signed_jwt"
      | "enterprise_idp";
  }
>;

export interface CredentialBodyInput {
  mode:
    | "none"
    | "header"
    | "query"
    | "bearer"
    | "basic"
    | "aws_sigv4"
    | "signed_jwt"
    | "enterprise_idp"
    | "connection"
    | "oauth2_client";
  headers?: Record<string, string> | undefined;
  query?: Record<string, string> | undefined;
  token?: string | undefined;
  private_key?: string | undefined;
  username?: string | undefined;
  password?: string | undefined;
  access_key_id?: string | undefined;
  secret_access_key?: string | undefined;
  session_token?: string | undefined;
  issuer?: string | undefined;
  id_token?: string | undefined;
  expires_at?: string | undefined;
  client_id?: string | undefined;
  client_secret?: string | undefined;
}

export function credentialValueOf(body: CredentialBodyInput): StaticCredentialValue | Rejection {
  switch (body.mode) {
    case "connection":
      return reject.badRequest("connection mode carries no credential value");
    case "oauth2_client":
      return reject.badRequest("oauth2_client is only available for a saved MCP connector");
    case "none":
      return { mode: "none" };
    case "header":
      if (!body.headers) return reject.badRequest("header mode requires headers");
      return { mode: "header", headers: body.headers };
    case "query":
      if (!body.query) return reject.badRequest("query mode requires query");
      return { mode: "query", query: body.query };
    case "bearer":
      if (!body.token) return reject.badRequest("bearer mode requires token");
      return { mode: "bearer", token: body.token };
    case "signed_jwt":
      if (!body.private_key) return reject.badRequest("signed_jwt requires private_key");
      return { mode: "signed_jwt", private_key: body.private_key };
    case "enterprise_idp":
      if (!body.issuer || !body.id_token || !body.client_id || !body.client_secret)
        return reject.badRequest(
          "enterprise_idp requires issuer, id_token, client_id, and client_secret",
        );
      return {
        mode: "enterprise_idp",
        issuer: body.issuer,
        id_token: body.id_token,
        ...(body.expires_at ? { expires_at: new Date(body.expires_at) } : {}),
        client_id: body.client_id,
        client_secret: body.client_secret,
      };
    case "basic":
      if (!body.username || body.password === undefined) {
        return reject.badRequest("basic mode requires username and password");
      }
      return {
        mode: "basic",
        username: body.username,
        password: body.password,
      };
    case "aws_sigv4":
      if (!body.access_key_id || !body.secret_access_key) {
        return reject.badRequest("aws_sigv4 mode requires access_key_id and secret_access_key");
      }
      return {
        mode: "aws_sigv4",
        access_key_id: body.access_key_id,
        secret_access_key: body.secret_access_key,
        ...(body.session_token ? { session_token: body.session_token } : {}),
      };
  }
}

const CredentialSummary = z
  .object({
    speaks_as: VerifiedProviderIdentitySchema.nullable(),
    mode: z.string(),
    environment: z.enum(["dev", "prod"]),
    connection: ConnectionSummarySchema.nullable(),
    header_names: z.array(z.string()),
    missing_scopes: z.array(z.string()),
    updated_at: z.string(),
  })
  .nullable()
  .openapi("ConnectorCredentialSummary");

type CredentialSummaryBody = z.infer<typeof CredentialSummary>;
type AttachInput = { readonly id: string } & z.infer<typeof CredentialBody>;

export const getConnectorCredentialOperation = defineOperation<
  { readonly id: string },
  CredentialSummaryBody
>({
  id: "connector.credential.get",
  summary:
    "How a connector authenticates — the mode and the connection it uses, never the material",
  permission: "connector:read",
  resource: { type: "connector", param: "id" },
  effect: "read",
  async handler(scope, { id }) {
    const connector = await getConnector(scope.tenant_id, id, scope.db);
    if (!connector) return reject.notFound("connector");
    const summary = await describeCredentialForConnector(
      scope.tenant_id,
      id,
      connector.environment,
      scope.db,
    );
    if (!summary || !credentialServesAuthType(connector.auth_type, summary.mode)) return null;
    const diff = await computeConnectorScopeDiff(scope.db, scope.tenant_id, connector);
    return {
      ...summary,
      missing_scopes: diff?.partial_grant === true ? diff.missing : [],
    };
  },
  http: {
    method: "get",
    path: "/v1/connectors/{id}/credential",
    tags: ["connectors"],
    params: IdParam,
    response: CredentialSummary,
    errors: { 404: "Not found" },
    toInput: ({ param }) => ({ id: (param as { id: string }).id }),
    toBody: (result) => result,
  },
});

export const attachConnectorCredentialsOperation = defineOperation<
  AttachInput,
  { readonly id: string }
>({
  id: "connector.credentials.attach",
  summary: "Attach credentials to a connector",
  permission: "vault:write",
  resource: { type: "connector", param: "id" },
  effect: "write",
  audit: AuditAction.VAULT_ITEM_CREATED,
  async handler(scope, body) {
    const principal = scope.principal;
    if (!principal) return reject.unauthorized();
    const actor = actorOf(principal);
    const connector = await getConnector(scope.tenant_id, body.id, scope.db);
    if (!connector) return reject.notFound("connector");

    if (body.mode === "connection") {
      if (!body.connection_id) return reject.badRequest("connection mode requires connection_id");
      const connection = await getConnection(scope.db, scope.tenant_id, body.connection_id);
      if (connector.auth_type !== "oauth2") {
        await updateConnector(scope.tenant_id, body.id, { auth_type: "oauth2" }, actor, scope.db);
      }
      const row = await upsertCredential(
        {
          tenant_id: scope.tenant_id,
          connector_id: body.id,
          environment: connector.environment,
          mode: "oauth2",
          value: { mode: "oauth2", access_token: "", token_type: "Bearer" },
          connection_id: connection.id,
          actor_id: principal.id,
          actor,
          source: "http_route",
        },
        scope.db,
      );
      await completeConnectorReauthorization(scope.db, {
        tenant_id: scope.tenant_id,
        connector_id: body.id,
        actor_id: principal.id,
        actor,
      });
      return { id: row.id };
    }

    if (body.mode === "oauth2_client") {
      if (!body.client_id || !body.client_secret)
        return reject.badRequest("oauth2_client mode requires client_id and client_secret");
      const saved = await saveOperatorOAuthClient(scope.db, {
        tenant_id: scope.tenant_id,
        connector_id: body.id,
        environment: connector.environment,
        client_id: body.client_id,
        client_secret: body.client_secret,
        confirmed_issuer: body.issuer,
        actor_id: principal.id,
        actor,
        request_source: scope.request_source ?? "api",
      });
      if (saved.ok) return { id: saved.credential_id };
      if (saved.reason === "issuer_unconfirmed")
        return reject.status(
          409,
          "mcp_oauth_issuer_unconfirmed",
          `this MCP server signs in at ${saved.issuer}, which would receive the client secret; nothing was saved`,
          { issuer: saved.issuer },
          "check the address, then send the request again with issuer set to it",
        );
      return saved.reason === "not_oauth2"
        ? reject.badRequest("oauth2_client credentials require an mcp connector that uses oauth2")
        : reject.status(
            502,
            "mcp_oauth_issuer_unresolved",
            "the sign-in service of this MCP server could not be found, so the client secret was not saved",
            undefined,
            "check the address of the MCP server, or set config.mcp.auth.issuer to the address of its authorization server",
          );
    }

    const value = credentialValueOf(body);
    if (isRejection(value)) return value;
    if (value.mode === "enterprise_idp") {
      const mcpAuth = (connector.config?.mcp as { auth?: { kind?: unknown } } | undefined)?.auth;
      if (mcpAuth?.kind !== "enterprise_managed")
        return reject.badRequest(
          "enterprise_idp credentials require mcp.auth.kind enterprise_managed",
        );
    }
    if (value.mode === "signed_jwt") {
      try {
        const config = parseSignedJwtConfig(connector.config ?? {});
        await validateSignedJwtPrivateKey(value.private_key, config.algorithm);
      } catch (error) {
        return reject.badRequest(
          error instanceof Error ? error.message : "Invalid signed JWT credential",
        );
      }
    }

    if (value.mode !== "enterprise_idp" && connector.auth_type !== value.mode) {
      await updateConnector(scope.tenant_id, body.id, { auth_type: value.mode }, actor, scope.db);
    }

    const row = await upsertCredential(
      {
        tenant_id: scope.tenant_id,
        connector_id: body.id,
        environment: connector.environment,
        mode: value.mode,
        value,
        actor_id: principal.id,
        actor,
        source: "http_route",
      },
      scope.db,
    );
    await completeConnectorReauthorization(scope.db, {
      tenant_id: scope.tenant_id,
      connector_id: body.id,
      actor_id: principal.id,
      actor,
    });
    return { id: row.id };
  },
  http: {
    method: "post",
    path: "/v1/connectors/{id}/credentials",
    tags: ["connectors"],
    params: IdParam,
    body: CredentialBody,
    response: z.object({ id: z.string() }),
    success: { status: 201, description: "Created" },
    errors: {
      400: "Bad request",
      404: "Not found",
      409: "The client secret would go to a sign-in service you have not confirmed",
      502: "The sign-in service of the MCP server could not be found",
    },
    toInput: ({ param, json }) => ({
      id: (param as { id: string }).id,
      ...(json as z.infer<typeof CredentialBody>),
    }),
    toBody: (result) => result,
  },
});
