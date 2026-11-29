import { type OpenAPIHono, z } from "@hono/zod-openapi";
import { defineOperation, reject, toHonoRoute } from "../../../api/index.ts";
import { AuditAction } from "../../../audit/index.ts";
import {
  BrokerRegistrationError,
  brokerProviderSlugs,
  consumeBrokerDeliveryFromCloud,
  importBrokerDeliveryToConnector,
  readBrokerDeliveryStatus,
  registerBrokerInstance,
  revokeBrokerInstance,
  startBrokerOAuth,
} from "../../../connectors/index.ts";
import type { AppEnv } from "../../openapi.ts";

const RequestSchema = z
  .object({ broker_url: z.string().url() })
  .openapi("BrokerRegistrationRequest");
const ResponseSchema = z.object({
  instance_id: z.string().uuid(),
  broker_url: z.string().url(),
  registered_at: z.string().datetime(),
});
const ProviderParamSchema = z.object({ provider: z.enum(brokerProviderSlugs) });
const OAuthStartResponseSchema = z.object({
  authorization_url: z.string().url(),
  state: z.string().min(16),
});
const ImportDeliveryBody = z.object({
  connector_id: z.string().uuid(),
  environment: z.enum(["dev", "prod"]),
  provider: z.enum(brokerProviderSlugs),
});
const DeliveryParamSchema = z.object({ deliveryId: z.string().uuid() });
const DeliveryStatusBody = z.object({ provider: z.enum(brokerProviderSlugs) });

const registerBrokerOperation = defineOperation<
  z.infer<typeof RequestSchema>,
  z.infer<typeof ResponseSchema>
>({
  id: "connector.broker_register",
  summary: "Opt this Engine instance into the SubKit Cloud connector broker",
  permission: "settings:write:global",
  effect: "write",
  audit: AuditAction.OAUTH_CLIENT_REGISTERED,
  handler: async (scope, input) => {
    try {
      const result = await registerBrokerInstance({ db: scope.db, broker_url: input.broker_url });
      return {
        instance_id: result.instance_id,
        broker_url: result.broker_url,
        registered_at: result.registered_at,
      };
    } catch (error) {
      if (error instanceof BrokerRegistrationError)
        return reject.status(
          error.code === "invalid_broker_url" ? 400 : 502,
          error.code,
          error.message,
        );
      throw error;
    }
  },
  http: {
    method: "post",
    path: "/v1/connectors/broker/registration",
    tags: ["connectors"],
    body: RequestSchema,
    response: ResponseSchema,
    errors: { 400: "Invalid broker URL", 502: "Cloud broker unavailable or rejected registration" },
    toInput: ({ json }) => json as z.infer<typeof RequestSchema>,
    toBody: (result) => result,
  },
});

const revokeBrokerOperation = defineOperation<Record<string, never>, null>({
  id: "connector.broker_revoke",
  summary: "Revoke this Engine instance at the cloud connector broker",
  permission: "settings:write:global",
  effect: "write",
  audit: AuditAction.CONNECTOR_BROKER_REVOKED,
  handler: async (scope) => {
    try {
      await revokeBrokerInstance({ db: scope.db });
      return null;
    } catch (error) {
      if (error instanceof BrokerRegistrationError)
        return reject.status(502, error.code, error.message);
      throw error;
    }
  },
  http: {
    method: "delete",
    path: "/v1/connectors/broker/registration",
    tags: ["connectors"],
    response: z.null(),
    errors: { 502: "Cloud broker unavailable or rejected revocation" },
    toInput: () => ({}),
    toBody: () => null,
  },
});

export function registerBrokerRoutes(app: OpenAPIHono<AppEnv>): void {
  toHonoRoute(app, registerBrokerOperation);
  toHonoRoute(app, revokeBrokerOperation);
  const start = defineOperation<
    z.infer<typeof ProviderParamSchema>,
    z.infer<typeof OAuthStartResponseSchema>
  >({
    id: "connector.broker_oauth_start",
    summary: "Begin a brokered OAuth flow for an allowlisted provider",
    permission: "connector:oauth",
    resource: { type: "connector_provider", param: "provider" },
    effect: "write",
    audit: AuditAction.OAUTH_CLIENT_REGISTERED,
    handler: async (scope, { provider }) => {
      try {
        return await startBrokerOAuth({ db: scope.db, provider });
      } catch (error) {
        if (error instanceof BrokerRegistrationError)
          return reject.status(502, error.code, error.message);
        throw error;
      }
    },
    http: {
      method: "post",
      path: "/v1/connectors/broker/{provider}/oauth/start",
      tags: ["connectors"],
      params: ProviderParamSchema,
      response: OAuthStartResponseSchema,
      errors: { 502: "Cloud broker unavailable, not registered, or rejected the request" },
      toInput: ({ param }) => param as z.infer<typeof ProviderParamSchema>,
      toBody: (result) => result,
    },
  });
  toHonoRoute(app, start);
  const status = defineOperation<
    z.infer<typeof DeliveryParamSchema> & z.infer<typeof DeliveryStatusBody>,
    { status: "pending" | "ready" }
  >({
    id: "connector.broker_oauth_status",
    summary: "Read whether a brokered OAuth connection is ready to import",
    permission: "connector:oauth",
    effect: "read",
    handler: async (scope, input) => {
      try {
        return await readBrokerDeliveryStatus({
          db: scope.db,
          provider: input.provider,
          delivery_id: input.deliveryId,
        });
      } catch (error) {
        if (error instanceof BrokerRegistrationError)
          return reject.status(502, error.code, error.message);
        throw error;
      }
    },
    http: {
      method: "post",
      path: "/v1/connectors/broker/deliveries/{deliveryId}/status",
      tags: ["connectors"],
      params: DeliveryParamSchema,
      body: DeliveryStatusBody,
      response: z.object({ status: z.enum(["pending", "ready"]) }),
      errors: { 502: "Cloud broker unavailable or the delivery is no longer active" },
      toInput: ({ param, json }) => ({
        ...(param as z.infer<typeof DeliveryParamSchema>),
        ...(json as z.infer<typeof DeliveryStatusBody>),
      }),
      toBody: (result) => result,
    },
  });
  toHonoRoute(app, status);
  const consume = defineOperation<
    z.infer<typeof DeliveryParamSchema> & z.infer<typeof ImportDeliveryBody>,
    { credential_id: string; provider: z.infer<typeof ImportDeliveryBody>["provider"] }
  >({
    id: "connector.broker_oauth_import",
    summary: "Consume one brokered OAuth delivery into a connector vault entry",
    permission: "vault:write",
    effect: "write",
    audit: AuditAction.VAULT_ITEM_CREATED,
    handler: async (scope, input) => {
      const principal = scope.principal;
      if (!principal) return reject.unauthorized();
      try {
        const envelope = await consumeBrokerDeliveryFromCloud({
          db: scope.db,
          provider: input.provider,
          delivery_id: input.deliveryId,
        });
        return await importBrokerDeliveryToConnector({
          db: scope.db,
          raw: envelope,
          tenant_id: scope.tenant_id,
          connector_id: input.connector_id,
          environment: input.environment,
          actor_id: principal.id,
        });
      } catch (error) {
        if (error instanceof BrokerRegistrationError)
          return reject.status(502, error.code, error.message);
        throw error;
      }
    },
    http: {
      method: "post",
      path: "/v1/connectors/broker/deliveries/{deliveryId}/import",
      tags: ["connectors"],
      params: DeliveryParamSchema,
      body: ImportDeliveryBody,
      response: z.object({
        credential_id: z.string().uuid(),
        provider: z.enum(brokerProviderSlugs),
      }),
      errors: { 502: "Cloud broker unavailable or the delivery was already consumed" },
      toInput: ({ param, json }) => ({
        ...(param as z.infer<typeof DeliveryParamSchema>),
        ...(json as z.infer<typeof ImportDeliveryBody>),
      }),
      toBody: (result) => result,
    },
  });
  toHonoRoute(app, consume);
}
