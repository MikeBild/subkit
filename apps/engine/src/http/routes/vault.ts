import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { ErrorSchema, IdParam } from "../../api/common-schemas.ts";
import {
  approveVaultPaymentOperation,
  listVaultPaymentsOperation,
  rejectVaultPaymentOperation,
} from "../../api/index.ts";
import { toHonoRoute } from "../../api/operations/hono.ts";
import {
  createVaultItemOperation,
  deleteVaultItemOperation,
  getVaultItemOperation,
  importVaultLoginsOperation,
  listVaultItemsOperation,
  revealVaultItemOperation,
  updateVaultItemOperation,
  vaultItemActivityOperation,
  vaultOverviewOperation,
} from "../../api/operations/vault.ts";

import { actorOf } from "../../audit/index.ts";
import * as connectorSvc from "../../connectors/index.ts";
import { resolveConnectorOAuthConfig } from "../../connectors/index.ts";
import {
  findLiveCredential,
  getCredentialForConnector,
  rotateOAuth2Tokens,
  runRefreshTokenGrant,
} from "../../credentials/index.ts";
import { BadRequestError, NotFoundError } from "../errors.ts";
import { requireAuth } from "../middleware/auth.ts";
import { requirePermission } from "../middleware/require-permission.ts";
import type { AppEnv } from "../openapi.ts";

const CredentialRowSchema = z
  .object({
    id: z.string(),
    tenant_id: z.string(),
    connector_id: z.string(),
    environment: z.string(),
    mode: z.string(),
    oauth2_expires_at: z.string().nullable(),
    updated_at: z.string(),
  })
  .openapi("CredentialRow");

const rotateRouteSpec = createRoute({
  method: "post",
  path: "/v1/vault/{id}/refresh",
  tags: ["vault"],
  summary: "Refresh the OAuth token of a connector vault item",
  security: [{ bearerAuth: [] }],
  request: {
    params: IdParam,
    body: { content: { "application/json": { schema: z.object({}).optional() } } },
  },
  responses: {
    200: { description: "OK", content: { "application/json": { schema: CredentialRowSchema } } },
    400: { description: "Bad request", content: { "application/json": { schema: ErrorSchema } } },
    404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
  },
});

function registerVaultRefreshRoute(app: OpenAPIHono<AppEnv>): void {
  app.use("/v1/vault/:id/refresh", async (c, next) => {
    const id = c.req.param("id");
    return requirePermission("vault:rotate", () => ({ type: "vault", id }))(c, next);
  });

  app.openapi(rotateRouteSpec, async (c) => {
    const principal = requireAuth(c);
    const db = c.get("db");
    const { id } = c.req.valid("param");

    const row = await findLiveCredential(db, principal.tenant_id, id);
    if (!row) throw new NotFoundError("vault item");

    if (row.mode !== "oauth2") {
      throw new BadRequestError("cannot_rotate_plain_credential", {
        mode: row.mode,
        hint: "POST /v1/connectors/:id/credentials with a new payload, or PATCH /v1/vault/:id for a secret or login",
      });
    }

    if (row.connector_id == null) {
      throw new BadRequestError("cannot_rotate_non_connector_credential", {
        hint: "credential is not owned by a connector",
      });
    }
    const connectorId = row.connector_id;

    const connector = await connectorSvc.getConnector(principal.tenant_id, connectorId, db);
    if (!connector) throw new NotFoundError("connector");

    const cfg = await resolveConnectorOAuthConfig(db, principal.tenant_id, connector);
    if (!cfg) {
      throw new BadRequestError("connector is missing oauth2 config (issuer_url + client_id)");
    }

    const fetched = await getCredentialForConnector(
      principal.tenant_id,
      connectorId,
      row.environment as "dev" | "prod",
      db,
    );
    if (fetched?.value.mode !== "oauth2") {
      throw new BadRequestError("credential is not in oauth2 mode");
    }
    if (!fetched.value.refresh_token) {
      throw new BadRequestError("oauth2 credential has no refresh token to rotate");
    }

    const bundle = await runRefreshTokenGrant(cfg, fetched.value.refresh_token, {
      tenant_id: principal.tenant_id,
      exec: db,
    });
    await rotateOAuth2Tokens(
      {
        tenant_id: principal.tenant_id,
        credential_id: id,
        expected_generation: fetched.row.credential_generation,
        access_token: bundle.access_token,
        verified_identity: bundle.verified_identity ?? null,
        token_type: bundle.token_type,
        scope: bundle.scope ?? undefined,
        refresh_token: bundle.refresh_token ?? fetched.value.refresh_token,
        expires_at: bundle.expires_at,
        actor_id: principal.id,
        actor: actorOf(principal),
      },
      db,
    );

    const updated = await findLiveCredential(db, principal.tenant_id, id);
    if (!updated) throw new NotFoundError("vault item");

    return c.json(
      {
        id: updated.id,
        tenant_id: updated.tenant_id,
        connector_id: connectorId,
        environment: updated.environment,
        mode: updated.mode,
        oauth2_expires_at: updated.oauth2_expires_at
          ? updated.oauth2_expires_at.toISOString()
          : null,
        updated_at: updated.updated_at.toISOString(),
      },
      200,
    );
  });
}

export function registerVaultRoutes(app: OpenAPIHono<AppEnv>): void {
  registerVaultRefreshRoute(app);
  toHonoRoute(app, listVaultPaymentsOperation);
  toHonoRoute(app, approveVaultPaymentOperation);
  toHonoRoute(app, rejectVaultPaymentOperation);
  toHonoRoute(app, vaultOverviewOperation);
  toHonoRoute(app, listVaultItemsOperation);
  toHonoRoute(app, createVaultItemOperation);
  toHonoRoute(app, importVaultLoginsOperation);
  toHonoRoute(app, getVaultItemOperation);
  toHonoRoute(app, updateVaultItemOperation);
  toHonoRoute(app, deleteVaultItemOperation);
  toHonoRoute(app, revealVaultItemOperation);
  toHonoRoute(app, vaultItemActivityOperation);
}
