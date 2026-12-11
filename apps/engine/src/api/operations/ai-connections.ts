import { createPrivateKey, X509Certificate } from "node:crypto";
import { z } from "@hono/zod-openapi";
import {
  AI_CONNECTION_KINDS,
  AiConnectionBaseUrl as BaseUrl,
  isAiProviderPresetId,
  MODEL_CAPABILITY_CHECKS,
  requiresAiConnectionUrl,
} from "@shared/llm-providers.ts";
import { AuditAction } from "../../audit/index.ts";
import { getConfig } from "../../config/index.ts";
import { classifyLocalTarget, isPrivateOrLoopback } from "../../connectors/index.ts";
import {
  AiConnectionModelSelectionRequired,
  AiConnectionProbeFailed,
  ConnectionModelId,
  createAiConnection,
  createVerifiedAiConnection,
  deleteAiConnection,
  listAiConnectionModels,
  listAiConnections,
  readAiConnectionForRuntime,
  resolveModelRoute,
  testAiConnectionReplacementKey,
  testConnectionCapabilities,
  updateAiConnection,
  workspaceAccessFor,
} from "../../llm/index.ts";
import { IdParam } from "../common-schemas.ts";
import { CHECK_FAILURE_422, rejectCheckFailure } from "./ai-connection-check.ts";
import { defineOperation, isRejection, reject } from "./index.ts";

const Kind = z.enum(AI_CONNECTION_KINDS);
const Name = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u);
const ApiKey = z.string().min(1).max(16_384);
const Region = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{0,62}$/);

const Pem = z.string().min(1).max(65_536).openapi({ writeOnly: true });
const Transport = z
  .object({
    proxy_url: BaseUrl.refine(
      (v) => new URL(v).pathname === "/",
      "Supply the proxy origin without a path",
    ).optional(),
    ca_pem: Pem.optional(),
    client: z.object({ certificate_pem: Pem, key_pem: Pem }).strict().optional(),
  })
  .strict()
  .refine((profile) => {
    try {
      if (profile.ca_pem) new X509Certificate(profile.ca_pem);
      if (profile.client) {
        const cert = new X509Certificate(profile.client.certificate_pem);
        if (!cert.checkPrivateKey(createPrivateKey(profile.client.key_pem))) return false;
      }
      return true;
    } catch {
      return false;
    }
  }, "Supply a valid CA certificate and matching client certificate and private key");

const CreateBody = z
  .object({
    name: Name,
    kind: Kind,
    verify_model: ConnectionModelId.optional().describe(
      "Generate a short response with this model before saving the connection.",
    ),
    discover_model: z
      .boolean()
      .optional()
      .describe("Discover and verify an unambiguous model before saving the connection."),
    switched_from: ConnectionModelId.optional().describe(
      "The model that failed the check when verify_model is the suggested model taken instead. Recorded in the audit log.",
    ),
    base_url: BaseUrl.optional(),
    preset_id: z
      .string()
      .refine(isAiProviderPresetId, "unknown provider preset")
      .optional()
      .describe(
        "The provider preset the connection was set up from, such as litellm or bifrost. Lets SubKit recognize a gateway on any address.",
      ),
    region: Region.optional(),
    api_key: ApiKey.optional(),
    transport: Transport.optional(),
  })
  .strict()
  .openapi("CreateAiConnectionBody");

const Check = z.enum(MODEL_CAPABILITY_CHECKS);
const TestReport = z
  .object({
    model: z.string(),
    checks: z.array(Check),
    context_tokens: z.number().int().positive().nullable(),
    model_max_context_tokens: z.number().int().positive().nullable().optional(),
    estimated_usd: z.number().nonnegative().nullable(),
    max_output_tokens_per_call: z.number().int().positive(),
    results: z.partialRecord(Check, z.boolean().nullable()).nullable(),
    suggested_roles: z.array(z.string()),
  })
  .openapi("AiConnectionTestReport");

const Connection = z
  .object({
    id: z.uuid(),
    name: Name,
    kind: Kind,
    base_url: z.string().nullable(),
    preset_id: z.string().nullable().optional(),
    region: Region.nullable().optional(),
    has_key: z.boolean(),
    policy_refusal: z.string().nullable().optional(),
    last_test_at: z.iso.datetime().nullable(),
    last_test_result: z.union([TestReport, z.null()]),
    created_at: z.iso.datetime(),
    updated_at: z.iso.datetime(),
  })
  .openapi("AiConnection");

const Connections = z.object({ items: z.array(Connection) }).openapi("AiConnections");
const Deletion = z.object({ deleted: z.literal(true) }).openapi("AiConnectionDeletion");
const ConnectPath = "/v1/settings/ai/connections";

export const listAiConnectionsOperation = defineOperation<
  Record<string, never>,
  z.infer<typeof Connections>
>({
  id: "settings.ai.connections.list",
  summary: "List AI connections in the current workspace",
  permission: "settings:read",
  effect: "read",
  async handler(scope) {
    return { items: await listAiConnections(scope.db, scope.tenant_id) };
  },
  http: {
    method: "get",
    path: ConnectPath,
    tags: ["settings"],
    response: Connections,
    success: { status: 200, description: "Connection metadata without keys" },
    errors: { 401: "Unauthorized", 403: "Forbidden" },
    toInput: () => ({}),
    toBody: (result) => result,
  },
  tool: {
    name: "ai_connection_status",
    description:
      "Read this workspace’s AI access, default chat route and latest capability checks. access.chat_models lists the chat models a conversation can choose, with display names. For the model recorded for an actual call, use get_llm_usage.",
    input: z.object({}).strict(),
    gate: "enforced",
    toInput: () => ({}),
    async toResult(outcome, _input, ctx) {
      if (isRejection(outcome)) return { ok: false, data: { error: outcome.code } };
      const workspace = await ctx.engineClient.identity.whoami();
      if (!workspace) return { ok: false, data: { error: "workspace_not_found" } };
      const setup = await workspaceAccessFor(ctx.db, workspace, "chat");
      const access = setup.access;
      const route =
        setup.route ?? (access.configured ? await resolveModelRoute(ctx.tenant_id, ctx.db) : null);
      return {
        ok: true,
        data: {
          access,
          default_chat_route: route
            ? {
                provider: route.provider,
                model: route.primary,
                fallback_provider: route.fallback_provider,
                fallback_model: route.fallback,
                ...(route.targets ? { targets: route.targets } : {}),
              }
            : null,
          connections: outcome.items.map(({ id, name, kind, last_test_at, last_test_result }) => ({
            id,
            name,
            kind,
            last_test_at,
            last_test_result,
          })),
        },
      };
    },
  },
});

function validateConnectionUrl(
  baseUrl: string | null | undefined,
  transport?: z.infer<typeof Transport>,
) {
  const config = getConfig();
  if (baseUrl) {
    const url = new URL(baseUrl);
    if ((transport?.ca_pem || transport?.client) && url.protocol !== "https:")
      return reject.unprocessable("TLS credentials require an HTTPS server URL.");
    const local = classifyLocalTarget(url) !== null;
    const privateAddress = local || isPrivateOrLoopback(url.hostname);
    if (
      privateAddress &&
      (config.auth.hosted.enabled || config.connectors.local_servers === "deny")
    ) {
      return reject.unprocessable(
        "Local model servers require a self-hosted engine that allows them.",
        undefined,
        "ai_connection_url_refused",
      );
    }
  }
  return null;
}

const urlRequired = () =>
  reject.unprocessable("Enter the server’s base URL.", undefined, "ai_connection_url_required");
const nameTaken = () =>
  reject.conflict("An AI connection already has that name.", undefined, "ai_connection_name_taken");

export const createAiConnectionOperation = defineOperation<
  z.infer<typeof CreateBody>,
  z.infer<typeof Connection>
>({
  id: "settings.ai.connections.create",
  summary: "Save a named AI connection in the current workspace",
  permission: "settings:write",
  requiredPermissions: [{ permission: "identity:write" }],
  effect: "write",
  audit: AuditAction.SETTINGS_CHANGED,
  async handler(scope, input) {
    const invalidUrl = validateConnectionUrl(input.base_url, input.transport);
    if (invalidUrl) return invalidUrl;
    if (requiresAiConnectionUrl(input.kind) && !input.base_url) return urlRequired();
    const actor = {
      tenant_id: scope.tenant_id,
      actor_type: scope.actor.type,
      actor_id: scope.actor.id,
    };
    try {
      const connection =
        input.verify_model || input.discover_model
          ? await createVerifiedAiConnection(
              scope.db,
              actor,
              input,
              input.verify_model,
              input.switched_from ? { switched_from: input.switched_from } : {},
            )
          : await createAiConnection(scope.db, actor, input);
      return connection ?? nameTaken();
    } catch (error) {
      if (error instanceof AiConnectionModelSelectionRequired)
        return reject.unprocessable(
          error.manualModel
            ? "Enter the model ID used by this server."
            : "Choose a model before saving this AI connection.",
          { models: error.models, manual_model: error.manualModel },
          "ai_connection_model_selection_required",
        );
      if (error instanceof AiConnectionProbeFailed) return rejectCheckFailure(error);
      throw error;
    }
  },
  http: {
    method: "post",
    path: ConnectPath,
    tags: ["settings"],
    body: CreateBody,
    response: Connection,
    success: { status: 201, description: "Named connection saved" },
    errors: {
      400: "Invalid input",
      401: "Unauthorized",
      403: "Forbidden",
      409: "Name in use",
      422: CHECK_FAILURE_422,
    },
    toInput: ({ json }) => json as z.infer<typeof CreateBody>,
    toBody: (result) => result,
  },
});

const UpdateBody = z
  .object({
    name: Name.optional(),
    base_url: BaseUrl.nullish(),
    api_key: ApiKey.nullish(),
    region: Region.nullish(),
    transport: Transport.optional(),
  })
  .strict()
  .refine((changes) => Object.keys(changes).length > 0, "Supply at least one change")
  .openapi("UpdateAiConnectionBody");

function workspaceCredentialConflict() {
  return reject.conflict(
    "Manage this connection's key through the workspace AI access setting.",
    undefined,
    "ai_connection_workspace_credential",
  );
}

export const updateAiConnectionOperation = defineOperation<
  z.infer<typeof IdParam> & { changes: z.infer<typeof UpdateBody> },
  z.infer<typeof Connection>
>({
  id: "settings.ai.connections.update",
  summary: "Edit a workspace AI connection or rotate its key",
  permission: "settings:write",
  requiredPermissions: [{ permission: "identity:write" }],
  effect: "write",
  audit: AuditAction.SETTINGS_CHANGED,
  async handler(scope, { id, changes }) {
    const invalidUrl = validateConnectionUrl(changes.base_url, changes.transport);
    if (invalidUrl) return invalidUrl;
    let testedEndpoint: string | null | undefined;
    if (typeof changes.api_key === "string" || changes.transport) {
      const endpoint = await readAiConnectionForRuntime(scope.db, scope.tenant_id, id);
      if (!endpoint) return reject.notFound("AI connection");
      if (endpoint.workspaceManagedCredential && changes.api_key !== undefined)
        return workspaceCredentialConflict();
      testedEndpoint = changes.base_url === undefined ? endpoint.baseUrl : changes.base_url;
      if (testedEndpoint === null && requiresAiConnectionUrl(endpoint.kind)) return urlRequired();
      const invalidTls = validateConnectionUrl(testedEndpoint, changes.transport);
      if (invalidTls) return invalidTls;
      if (typeof changes.api_key === "string") {
        const verified = await testAiConnectionReplacementKey(scope.db, scope.tenant_id, {
          id,
          tenantId: scope.tenant_id,
          kind: endpoint.kind,
          region: changes.region === undefined ? endpoint.region : changes.region,
          baseUrl: testedEndpoint,
          key: changes.api_key,
          ...(changes.transport
            ? {
                transport: {
                  ...(changes.transport.proxy_url
                    ? { proxy_url: changes.transport.proxy_url }
                    : {}),
                  ca: changes.transport.ca_pem ?? null,
                  cert: changes.transport.client?.certificate_pem ?? null,
                  key: changes.transport.client?.key_pem ?? null,
                },
              }
            : testedEndpoint === endpoint.baseUrl
              ? { transport: endpoint.transport }
              : {}),
        });
        if (!verified)
          return reject.unprocessable(
            "Could not verify the replacement key with this provider. Check the key and server URL.",
            undefined,
            "ai_connection_key_unverified",
          );
      }
    }
    const result = await updateAiConnection(
      scope.db,
      {
        tenant_id: scope.tenant_id,
        actor_type: scope.actor.type,
        actor_id: scope.actor.id,
      },
      id,
      changes,
      testedEndpoint,
    );
    if (result === "missing") return reject.notFound("AI connection");
    if (result === "endpoint_changed")
      return reject.conflict("The server URL changed during the key check. Retry the update.");
    if (result === "url_required") return urlRequired();
    if (result === "name_taken") return nameTaken();
    if (result === "tls_required")
      return reject.unprocessable(
        "Replace or remove the TLS credentials when changing the server URL.",
        undefined,
        "ai_connection_tls_required",
      );
    if (result === "key_required")
      return reject.unprocessable(
        "Replace or remove the saved key when changing the server URL.",
        undefined,
        "ai_connection_key_required",
      );
    if (result === "workspace_credential") return workspaceCredentialConflict();
    return result;
  },
  http: {
    method: "patch",
    path: `${ConnectPath}/{id}`,
    tags: ["settings"],
    params: IdParam,
    body: UpdateBody,
    response: Connection,
    success: { status: 200, description: "Updated connection metadata" },
    errors: {
      400: "Invalid input",
      401: "Unauthorized",
      403: "Forbidden",
      404: "Connection not found",
      409: "Name in use, endpoint changed, or key managed by workspace AI settings",
      422: "Unusable endpoint or key",
    },
    toInput: ({ param, json }) => ({
      ...(param as z.infer<typeof IdParam>),
      changes: json as z.infer<typeof UpdateBody>,
    }),
    toBody: (result) => result,
  },
});

export const deleteAiConnectionOperation = defineOperation<
  z.infer<typeof IdParam>,
  z.infer<typeof Deletion>
>({
  id: "settings.ai.connections.delete",
  summary: "Remove an AI connection and revoke its key",
  permission: "settings:write",
  requiredPermissions: [{ permission: "identity:write" }],
  effect: "write",
  audit: AuditAction.SETTINGS_CHANGED,
  async handler(scope, { id }) {
    const deleted = await deleteAiConnection(
      scope.db,
      {
        tenant_id: scope.tenant_id,
        actor_type: scope.actor.type,
        actor_id: scope.actor.id,
      },
      id,
    );
    if (deleted === "in_use")
      return reject.conflict(
        "Remove this connection from its model roles first.",
        undefined,
        "ai_connection_in_use",
      );
    return deleted ? { deleted: true } : reject.notFound("AI connection");
  },
  http: {
    method: "delete",
    path: `${ConnectPath}/{id}`,
    tags: ["settings"],
    params: IdParam,
    response: Deletion,
    success: { status: 200, description: "Connection and key removed" },
    errors: {
      401: "Unauthorized",
      403: "Forbidden",
      404: "Connection not found",
      409: "Connection used by a model role",
    },
    toInput: ({ param }) => param as z.infer<typeof IdParam>,
    toBody: (result) => result,
  },
});

const ModelQuery = z.object({ model: ConnectionModelId.optional() });
const ConnectionModels = z
  .object({
    models: z.array(z.string()),
    details: z
      .object({
        model: z.string(),
        context_tokens: z.number().int().positive().nullable(),
        advertised_tools: z.boolean().nullable(),
        advertised_embeddings: z.boolean().nullable(),
        pricing: z
          .object({
            currency: z.literal("USD"),
            input_per_mtok: z.number().nonnegative(),
            output_per_mtok: z.number().nonnegative(),
            per_request: z.number().nonnegative().nullable(),
            cache_read_per_mtok: z.number().nonnegative().optional(),
            cache_write_per_mtok: z.number().nonnegative().optional(),
          })
          .nullable(),
      })
      .optional(),
  })
  .openapi("AiConnectionModels");

export const listAiConnectionModelsOperation = defineOperation<
  z.infer<typeof IdParam> & z.infer<typeof ModelQuery>,
  z.infer<typeof ConnectionModels>
>({
  id: "settings.ai.connections.models",
  summary: "Read the chat models offered by a saved AI connection",
  permission: "settings:read",
  requiredPermissions: [{ permission: "identity:write" }],
  effect: "read",
  async handler(scope, { id, model }) {
    const result = await listAiConnectionModels(scope.db, scope.tenant_id, id, model);
    if (result.status === "ok")
      return { models: result.models, ...(result.details ? { details: result.details } : {}) };
    if (result.status === "policy_refused")
      return reject.conflict(result.reason, undefined, "ai_connection_policy_refused");
    if (result.status === "model_missing") return reject.notFound("Model in provider catalog");
    if (result.status === "missing") return reject.notFound("AI connection");
    if (result.status === "unsupported")
      return reject.unprocessable(
        "Enter the model identifier from the provider’s catalog.",
        undefined,
        "ai_connection_model_listing_unsupported",
      );
    return reject.status(
      502,
      "ai_connection_model_list_failed",
      "Could not load models. Check the server URL and API key.",
    );
  },
  http: {
    method: "get",
    path: `${ConnectPath}/{id}/models`,
    tags: ["settings"],
    params: IdParam,
    query: ModelQuery,
    response: ConnectionModels,
    success: { status: 200, description: "Model identifiers returned by the configured endpoint" },
    errors: {
      401: "Unauthorized",
      403: "Forbidden",
      404: "Connection or model not found",
      409: "Connection refused by workspace policy",
      422: "Listing unavailable",
      502: "Model server refused or unavailable",
    },
    toInput: ({ param, query }) => ({
      ...(param as z.infer<typeof IdParam>),
      ...(query as z.infer<typeof ModelQuery>),
    }),
    toBody: (result) => result,
    responseHeaders: () => ({ "Cache-Control": "no-store" }),
  },
});

const TestBody = z
  .object({
    model: ConnectionModelId,
    run: z.boolean().default(false),
    max_usd: z.number().finite().min(0).max(5).optional(),
    allow_unknown_cost: z.boolean().optional(),
  })
  .strict()
  .openapi("TestAiConnectionBody");
export const testAiConnectionOperation = defineOperation<
  z.infer<typeof IdParam> & z.infer<typeof TestBody>,
  z.infer<typeof TestReport>
>({
  id: "settings.ai.connections.test",
  summary: "Estimate or run a model capability test",
  permission: "settings:write",
  requiredPermissions: [{ permission: "identity:write" }],
  effect: "write",
  audit: AuditAction.SETTINGS_CHANGED,
  async handler(scope, input) {
    const report = await testConnectionCapabilities(
      scope.db,
      scope.tenant_id,
      input.id,
      input.model,
      { run: input.run, maxUsd: input.max_usd, allowUnknown: input.allow_unknown_cost },
      {
        user_id: scope.actor.id,
        actor_type: scope.actor.type === "unknown" ? "system" : scope.actor.type,
      },
      scope.request?.signal,
    );
    if (report === "missing" || report === "model_missing")
      return reject.notFound(report === "missing" ? "AI connection" : "Model in provider catalog");
    if (report === "policy_refused")
      return reject.conflict(
        "The workspace AI policy refuses this connection.",
        undefined,
        "ai_connection_policy_refused",
      );
    if (report === "changed")
      return reject.conflict(
        "The connection changed during the check. Test the current connection again.",
      );
    if (report === "unsupported")
      return reject.unprocessable(
        "This connection does not support capability tests.",
        undefined,
        "ai_connection_test_unsupported",
      );
    if (report === "catalog_failed")
      return reject.status(502, "ai_connection_model_list_failed", "Could not read model details.");
    if (report === "cost_approval")
      return reject.unprocessable(
        "Review the estimate and approve the cost before running the checks.",
        undefined,
        "ai_connection_test_cost",
      );
    if (report === "budget_exceeded")
      return reject.status(
        429,
        "llm_spend_limit_reached",
        "The workspace AI budget has been reached.",
      );
    return report;
  },
  http: {
    method: "post",
    path: `${ConnectPath}/{id}/test`,
    tags: ["settings"],
    params: IdParam,
    body: TestBody,
    response: TestReport,
    success: { status: 200, description: "Estimated cost or observed capabilities" },
    errors: {
      400: "Invalid input",
      401: "Unauthorized",
      403: "Forbidden",
      404: "Connection or model not found",
      409: "Connection changed",
      422: "Test unavailable or cost approval required",
      429: "Workspace budget reached",
      502: "Catalog unavailable",
    },
    toInput: ({ param, json }) => ({
      ...(param as z.infer<typeof IdParam>),
      ...(json as z.infer<typeof TestBody>),
    }),
    toBody: (result) => result,
    responseHeaders: () => ({ "Cache-Control": "no-store" }),
  },
});
