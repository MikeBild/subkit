import type { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "@hono/zod-openapi";
import { readJsonBody } from "@shared/read-json-body.ts";
import type { Context } from "hono";
import type { ZodType } from "zod";
import { getConfig } from "../../config/index.ts";
import {
  authenticateCloudBrokerRequest,
  BrokerRegistration,
  BrokerStart,
  brokerDeliveryStatus,
  CloudBrokerError,
  type CloudBrokerProviders,
  completeBrokerDelivery,
  consumeBrokerDelivery,
  registerCloudBrokerInstance,
  reserveBrokerOAuthStart,
  revokeCloudBrokerInstance,
} from "../../connectors/index.ts";
import type { AppEnv } from "../openapi.ts";
import { admitPersistentRateLimits, rateLimitBucketKey } from "../rate-limits/persistent.ts";

const CompleteSchema = z.object({ code: z.string().min(1).max(8192) });
const RefreshSchema = z.object({ refresh_token: z.string().min(1).max(8192) });
type RegistryRoute = Parameters<OpenAPIHono<AppEnv>["openAPIRegistry"]["registerPath"]>[0];

const json = (schema: Record<string, unknown> | ZodType) => ({ "application/json": { schema } });
const brokerErrors = {
  400: { description: "Malformed broker request", content: json({ type: "object" }) },
  401: { description: "Invalid instance signature", content: json({ type: "object" }) },
  404: {
    description: "Unknown provider, instance, or delivery",
    content: json({ type: "object" }),
  },
  409: { description: "Replayed broker request", content: json({ type: "object" }) },
  410: { description: "Revoked or expired broker resource", content: json({ type: "object" }) },
  429: { description: "Instance rate limit exceeded", content: json({ type: "object" }) },
};
const instanceSignatureHeaders = z.object({
  "x-subkit-instance-signature-alg": z.literal("ES256"),
  "x-subkit-instance-signature": z.string().min(1),
});
const instanceIdParams = z.object({ instanceId: z.string().uuid() });
const deliveryIdParams = z.object({ deliveryId: z.string().uuid() });
const publicKeySchema = z.object({
  kty: z.literal("EC"),
  crv: z.literal("P-256"),
  x: z.string(),
  y: z.string(),
});
const brokerStartSchema = z.object({
  instance_id: z.string().uuid(),
  provider: z.enum(["github", "slack", "notion", "linear", "hubspot"]),
  delivery_id: z.string().uuid().optional(),
  issued_at: z.string().datetime(),
  nonce: z.string().min(16),
});

function registerCloudBrokerOpenApi(app: OpenAPIHono<AppEnv>): void {
  const register = (
    method: "get" | "post" | "delete",
    path: string,
    operationId: string,
    summary: string,
    responses: RegistryRoute["responses"],
    request?: RegistryRoute["request"],
  ) => {
    app.openAPIRegistry.registerPath({
      method,
      path,
      operationId,
      tags: ["cloud broker"],
      summary,
      description:
        "Hosted broker endpoint for registered self-hosted instances. Requests are signed with the instance ES256 key; credentials are only returned as encrypted one-time deliveries.",
      ...(request ? { request } : {}),
      responses,
    });
  };
  const signedRequest = (schema: ZodType) => ({
    headers: instanceSignatureHeaders,
    body: { required: true, content: json(schema) },
  });

  register(
    "post",
    "/v1/cloud-broker/instances/register",
    "registerCloudBrokerInstance",
    "Register a signed self-hosted instance",
    {
      201: { description: "Registered instance", content: json({ type: "object" }) },
      ...brokerErrors,
    },
    signedRequest(
      z.object({
        public_key: publicKeySchema,
        transport_public_key: publicKeySchema,
        issued_at: z.string().datetime(),
        nonce: z.string().min(16),
      }),
    ),
  );
  register(
    "delete",
    "/v1/cloud-broker/instances/{instanceId}",
    "revokeCloudBrokerInstance",
    "Revoke a registered self-hosted instance",
    { 204: { description: "Instance revoked" }, ...brokerErrors },
    {
      ...signedRequest(
        z.object({
          instance_id: z.string().uuid(),
          issued_at: z.string().datetime(),
          nonce: z.string().min(16),
        }),
      ),
      params: instanceIdParams,
    },
  );
  register(
    "post",
    "/v1/cloud-broker/oauth/start",
    "startCloudBrokerOAuth",
    "Start a brokered OAuth delivery",
    {
      200: {
        description: "Provider authorization URL and opaque delivery state",
        content: json({
          type: "object",
          required: ["authorization_url", "state"],
          properties: {
            authorization_url: { type: "string", format: "uri" },
            state: { type: "string" },
          },
        }),
      },
      ...brokerErrors,
    },
    signedRequest(brokerStartSchema),
  );
  register(
    "post",
    "/v1/cloud-broker/oauth/refresh",
    "refreshCloudBrokerOAuth",
    "Refresh a brokered OAuth credential into a one-time encrypted delivery",
    {
      200: { description: "Encrypted one-time delivery", content: json({ type: "object" }) },
      ...brokerErrors,
    },
    signedRequest(brokerStartSchema.extend({ refresh_token: z.string().min(1).max(8192) })),
  );
  register(
    "post",
    "/v1/cloud-broker/oauth/deliveries/{deliveryId}/complete",
    "completeCloudBrokerOAuthDelivery",
    "Exchange a provider authorization code for an encrypted delivery",
    { 204: { description: "Delivery completed" }, ...brokerErrors },
    {
      params: deliveryIdParams,
      body: { required: true, content: json(z.object({ code: z.string().min(1).max(8192) })) },
    },
  );
  register(
    "post",
    "/v1/cloud-broker/oauth/deliveries/{deliveryId}/status",
    "cloudBrokerOAuthDeliveryStatus",
    "Read whether a brokered OAuth delivery is ready",
    {
      200: {
        description: "Delivery status",
        content: json(z.object({ status: z.enum(["pending", "ready"]) })),
      },
      ...brokerErrors,
    },
    { ...signedRequest(brokerStartSchema), params: deliveryIdParams },
  );
  register(
    "post",
    "/v1/cloud-broker/oauth/deliveries/{deliveryId}/consume",
    "consumeCloudBrokerOAuthDelivery",
    "Consume a one-time encrypted OAuth delivery",
    {
      200: {
        description: "Encrypted OAuth credential delivery",
        content: json({ type: "object" }),
      },
      ...brokerErrors,
    },
    {
      ...signedRequest(brokerStartSchema),
      params: deliveryIdParams,
    },
  );
}

function failure(
  c: { json: (data: unknown, status: 401 | 404 | 409 | 410) => Response },
  error: unknown,
) {
  if (!(error instanceof CloudBrokerError)) throw error;
  const status =
    error.code === "invalid_signature"
      ? 401
      : error.code === "replay"
        ? 409
        : error.code === "not_found"
          ? 404
          : 410;
  return c.json({ code: error.code, message: "broker request was refused" }, status);
}

function signature(c: { req: { header: (name: string) => string | undefined } }): string | null {
  const algorithm = c.req.header("x-subkit-instance-signature-alg");
  const value = c.req.header("x-subkit-instance-signature");
  return algorithm === "ES256" && value ? value : null;
}

async function admitBrokerInstance(
  c: Context<AppEnv>,
  instanceId: string,
): Promise<Response | null> {
  const config = getConfig();
  const max = config.server.hosted_rate_limit.principal_per_minute;
  if (max <= 0)
    return c.json(
      { code: "hosted_policy_unavailable", message: "Request admission is unavailable." },
      503,
    );
  const allowed = await admitPersistentRateLimits(
    [
      {
        bucket_key: rateLimitBucketKey(config.auth.session.secret, "broker_instance", instanceId),
        max,
      },
    ],
    c.get("db"),
  );
  if (allowed.allowed) return null;
  c.header("Retry-After", String(allowed.retry_after_seconds));
  return c.json(
    { code: "rate_limit_exceeded", message: "Too many requests. Try again shortly." },
    429,
  );
}

export function registerCloudBrokerRoutes(
  app: OpenAPIHono<AppEnv>,
  providers: CloudBrokerProviders | null,
): void {
  registerCloudBrokerOpenApi(app);
  function configuredProvider(id: z.infer<typeof BrokerStart>["provider"]) {
    const provider = providers?.[id];
    if (!provider) throw new CloudBrokerError("not_found");
    return provider;
  }

  app.post("/v1/cloud-broker/instances/register", async (c) => {
    if (!getConfig().auth.hosted.enabled) return c.json({ code: "not_found" }, 404);
    const body = await c.req.raw.text();
    const signed = signature(c);
    if (!signed) return c.json({ code: "invalid_signature" }, 401);
    try {
      BrokerRegistration.parse(JSON.parse(body));
      return c.json(
        await registerCloudBrokerInstance({ db: c.get("db"), body, signature: signed }),
        201,
      );
    } catch (error) {
      return failure(c, error);
    }
  });

  app.delete("/v1/cloud-broker/instances/:instanceId", async (c) => {
    if (!getConfig().auth.hosted.enabled) return c.json({ code: "not_found" }, 404);
    const body = await c.req.raw.text();
    const signed = signature(c);
    if (!signed) return c.json({ code: "invalid_signature" }, 401);
    try {
      const value = JSON.parse(body);
      if (value?.instance_id !== c.req.param("instanceId"))
        return c.json({ code: "bad_request" }, 400);
      await revokeCloudBrokerInstance({ db: c.get("db"), body, signature: signed });
      return c.body(null, 204);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.post("/v1/cloud-broker/oauth/start", async (c) => {
    if (!getConfig().auth.hosted.enabled) return c.json({ code: "not_found" }, 404);
    const body = await c.req.raw.text();
    const signed = signature(c);
    if (!signed) return c.json({ code: "invalid_signature" }, 401);
    try {
      const start = await authenticateCloudBrokerRequest({
        db: c.get("db"),
        body,
        signature: signed,
      });
      const limited = await admitBrokerInstance(c, start.instance_id);
      if (limited) return limited;
      const provider = configuredProvider(start.provider);
      const reserved = await reserveBrokerOAuthStart({
        db: c.get("db"),
        instance_id: start.instance_id,
        provider: start.provider,
        nonce: BrokerStart.parse(JSON.parse(body)).nonce,
      });
      const authorization_url = await provider.authorizationUrl({
        provider: start.provider,
        state: reserved.delivery_id,
      });
      return c.json({ authorization_url, state: reserved.delivery_id }, 200);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.post("/v1/cloud-broker/oauth/refresh", async (c) => {
    if (!getConfig().auth.hosted.enabled || !providers) return c.json({ code: "not_found" }, 404);
    const body = await c.req.raw.text();
    const signed = signature(c);
    if (!signed) return c.json({ code: "invalid_signature" }, 401);
    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch {
      return c.json({ code: "bad_request" }, 400);
    }
    const parsed = RefreshSchema.safeParse(value);
    if (!parsed.success) return c.json({ code: "bad_request" }, 400);
    const request = BrokerStart.safeParse(value);
    if (!request.success) return c.json({ code: "bad_request" }, 400);
    try {
      const start = await authenticateCloudBrokerRequest({
        db: c.get("db"),
        body,
        signature: signed,
      });
      const limited = await admitBrokerInstance(c, start.instance_id);
      if (limited) return limited;
      const reservation = await reserveBrokerOAuthStart({
        db: c.get("db"),
        instance_id: start.instance_id,
        provider: start.provider,
        nonce: request.data.nonce,
      });
      await completeBrokerDelivery({
        db: c.get("db"),
        delivery_id: reservation.delivery_id,
        exchangeCode: (provider) => {
          const refreshToken = configuredProvider(provider).refreshToken;
          if (!refreshToken) throw new CloudBrokerError("not_found");
          return refreshToken({ provider, refresh_token: parsed.data.refresh_token });
        },
      });
      return c.json(
        await consumeBrokerDelivery({
          db: c.get("db"),
          instance_id: start.instance_id,
          provider: start.provider,
          delivery_id: reservation.delivery_id,
        }),
      );
    } catch (error) {
      return failure(c, error);
    }
  });

  app.post("/v1/cloud-broker/oauth/deliveries/:deliveryId/complete", async (c) => {
    if (!getConfig().auth.hosted.enabled || !providers) return c.json({ code: "not_found" }, 404);
    const parsed = CompleteSchema.safeParse(await readJsonBody(c.req));
    if (!parsed.success) return c.json({ code: "bad_request" }, 400);
    try {
      await completeBrokerDelivery({
        db: c.get("db"),
        delivery_id: c.req.param("deliveryId"),
        exchangeCode: (provider) =>
          configuredProvider(provider).exchangeCode({ provider, code: parsed.data.code }),
      });
      return c.body(null, 204);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.post("/v1/cloud-broker/oauth/deliveries/:deliveryId/status", async (c) => {
    if (!getConfig().auth.hosted.enabled) return c.json({ code: "not_found" }, 404);
    const body = await c.req.raw.text();
    const signed = signature(c);
    if (!signed) return c.json({ code: "invalid_signature" }, 401);
    try {
      const start = await authenticateCloudBrokerRequest({
        db: c.get("db"),
        body,
        signature: signed,
        delivery_id: c.req.param("deliveryId"),
      });
      const limited = await admitBrokerInstance(c, start.instance_id);
      if (limited) return limited;
      return c.json(
        {
          status: await brokerDeliveryStatus({
            db: c.get("db"),
            instance_id: start.instance_id,
            delivery_id: c.req.param("deliveryId"),
            provider: start.provider,
          }),
        },
        200,
      );
    } catch (error) {
      return failure(c, error);
    }
  });

  app.get("/v1/cloud-broker/oauth/callback", async (c) => {
    if (!getConfig().auth.hosted.enabled || !providers) return c.json({ code: "not_found" }, 404);
    const deliveryId = c.req.query("state");
    const code = c.req.query("code");
    if (!deliveryId || !code) return c.json({ code: "bad_request" }, 400);
    try {
      await completeBrokerDelivery({
        db: c.get("db"),
        delivery_id: deliveryId,
        exchangeCode: (provider) => configuredProvider(provider).exchangeCode({ provider, code }),
      });
      return c.text("Connection completed. Return to SubKit.", 200);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.post("/v1/cloud-broker/oauth/deliveries/:deliveryId/consume", async (c) => {
    if (!getConfig().auth.hosted.enabled) return c.json({ code: "not_found" }, 404);
    const body = await c.req.raw.text();
    const signed = signature(c);
    if (!signed) return c.json({ code: "invalid_signature" }, 401);
    try {
      const start = await authenticateCloudBrokerRequest({
        db: c.get("db"),
        body,
        signature: signed,
        delivery_id: c.req.param("deliveryId"),
      });
      const limited = await admitBrokerInstance(c, start.instance_id);
      if (limited) return limited;
      return c.json(
        await consumeBrokerDelivery({
          db: c.get("db"),
          instance_id: start.instance_id,
          provider: start.provider,
          delivery_id: c.req.param("deliveryId"),
        }),
      );
    } catch (error) {
      return failure(c, error);
    }
  });
}
