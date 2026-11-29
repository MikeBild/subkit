import type { OpenAPIHono, RouteHandler } from "@hono/zod-openapi";
import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { ErrorSchema } from "../../api/common-schemas.ts";
import { issueBrowserSession, LocalPasswordSchema, setLocalPassword } from "../../auth/index.ts";
import { getConfig } from "../../config/index.ts";
import { parseMasterKeyHex } from "../../crypto/index.ts";
import { getDb } from "../../db/client.ts";
import { readEnv } from "../../env.ts";
import {
  BootstrapSetupPayloadSchema,
  consume,
  consumeWithCredentials,
  type LlmAccessProbe,
  readBootstrapStatus,
} from "../../onboarding/index.ts";
import { seedBuiltinRolesAndPermissions } from "../../rbac/index.ts";
import { crossOriginBrowserRequest } from "../browser-origin.ts";
import type { AppEnv } from "../openapi.ts";
import { cockpitLocation } from "./root.ts";

const SetupRequestBody = z
  .object({
    token: z.string().min(64).max(128),
    ...BootstrapSetupPayloadSchema.shape,
  })
  .openapi("SetupRequestBody");

const SetupResponse = z
  .object({
    tenant_id: z.string().uuid(),
    user_id: z.string().uuid(),
    api_key: z.string(),
    api_key_prefix: z.string(),
  })
  .openapi("SetupResponse");

const SetupStatusResponse = z
  .object({
    pending: z.boolean(),
    token_expired: z.boolean(),
  })
  .openapi("SetupStatusResponse");

const statusRoute = createRoute({
  method: "get",
  path: "/v1/setup",
  tags: ["setup"],
  summary: "Check whether first-run bootstrap is still pending",
  description:
    "Returns `{pending: true}` until the operator completes the first-run setup wizard. Drives the `subkit init` health probe so the CLI can refuse to prompt against an already-bootstrapped engine.",
  responses: {
    200: {
      description: "Bootstrap state",
      content: { "application/json": { schema: SetupStatusResponse } },
    },
  },
});

const postRoute = createRoute({
  method: "post",
  path: "/v1/setup",
  tags: ["setup"],
  summary: "Redeem the first-run bootstrap token and materialise tenant + admin",
  description:
    "Consumes the one-time token printed to engine stdout on a fresh install. Checks the LLM key with one live probe call first (provider `mock` passes without a call); a refused key answers 422 `llm_unreachable` and saves nothing. Then creates the tenant, admin user, admin API key, writes the LLM provider settings, and flips the post-bootstrap sentinel. The returned `api_key` is the only time the plaintext key is ever returned.",
  request: {
    body: { content: { "application/json": { schema: SetupRequestBody } } },
  },
  responses: {
    200: {
      description: "Bootstrap completed; admin API key returned",
      content: { "application/json": { schema: SetupResponse } },
    },
    400: {
      description: "Payload failed Zod validation",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "Token missing, expired, or did not match",
      content: { "application/json": { schema: ErrorSchema } },
    },
    409: {
      description:
        "Another first start is running right now (`in_progress`); wait for it, then retry with the same token if it failed",
      content: { "application/json": { schema: ErrorSchema } },
    },
    410: {
      description: "Bootstrap already completed; route is gone",
      content: { "application/json": { schema: ErrorSchema } },
    },
    422: {
      description:
        "The LLM provider did not accept the key in a live probe call (`llm_unreachable`); nothing was saved and the token stays valid",
      content: { "application/json": { schema: ErrorSchema } },
    },
    429: {
      description: "Rate limit exceeded for this client IP",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

const bootstrapStatusRoute = createRoute({
  method: "get",
  path: "/v1/bootstrap/status",
  tags: ["bootstrap"],
  summary: "Read the common first-run bootstrap state",
  responses: {
    200: {
      description: "Bootstrap state",
      content: {
        "application/json": {
          schema: SetupStatusResponse.extend({
            completed: z.boolean(),
          }).openapi("BootstrapStatusResponse"),
        },
      },
    },
  },
});

const bootstrapCompleteRoute = createRoute({
  method: "post",
  path: "/v1/bootstrap/complete",
  tags: ["bootstrap"],
  summary: "Complete first-run bootstrap using the one-time bootstrap key",
  request: {
    body: { content: { "application/json": { schema: SetupRequestBody } } },
  },
  responses: postRoute.responses,
});

const browserSetupRoute = createRoute({
  method: "post",
  path: "/v1/setup/browser",
  tags: ["setup"],
  summary: "Complete first-run setup and sign the owner into the Cockpit",
  request: {
    body: {
      content: {
        "application/json": {
          schema: SetupRequestBody.extend({
            admin_password: z.string().max(1024),
            export_master_key: z.boolean().optional(),
          }).openapi("BrowserSetupRequestBody"),
        },
      },
    },
  },
  responses: {
    ...postRoute.responses,
    200: {
      description: "Owner signed in with a browser session",
      content: {
        "application/json": {
          schema: z.object({
            redirect_to: z.string(),
            master_key_backup: z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .optional(),
          }),
        },
      },
    },
    403: {
      description: "Cross-origin browser request refused",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

type SetupFailure = Extract<Awaited<ReturnType<typeof consume>>, { status: "failed" }>;
function setupFailure(c: Context<AppEnv>, outcome: SetupFailure) {
  switch (outcome.code) {
    case "gone":
      return c.json({ code: "gone", message: outcome.message }, 410);
    case "rate_limited":
      return c.json({ code: "rate_limit_exceeded", message: outcome.message }, 429);
    case "invalid_token":
    case "token_expired":
      return c.json(
        {
          code: outcome.code,
          message: outcome.message,
          ...(outcome.hint ? { hint: outcome.hint } : {}),
        },
        401,
      );
    case "validation_failed":
      return c.json({ code: "validation_failed", message: outcome.message }, 400);
    case "in_progress":
      return c.json(
        {
          code: outcome.code,
          message: outcome.message,
          ...(outcome.hint ? { hint: outcome.hint } : {}),
        },
        409,
      );
    case "llm_unreachable":
      return c.json(
        {
          code: outcome.code,
          message: outcome.message,
          ...(outcome.hint ? { hint: outcome.hint } : {}),
        },
        422,
      );
    case "key_rejected":
      return c.json({ code: outcome.code, message: outcome.message }, 422);
    case "model_selection_required":
      return c.json(
        {
          code: outcome.code,
          message: outcome.message,
          ...(outcome.details ? { details: outcome.details } : {}),
        },
        422,
      );
  }
}

export function registerSetupRoute(
  app: OpenAPIHono<AppEnv>,
  deps: { probe?: LlmAccessProbe } = {},
): void {
  app.get("/setup", (c) => {
    const token = c.req.query("token");
    const fragment = token ? `#${new URLSearchParams({ token })}` : "";
    c.header("cache-control", "no-store");
    c.header("referrer-policy", "no-referrer");
    return c.redirect(`./cockpit/setup${fragment}`, 303);
  });

  app.openapi(statusRoute, async (c) => {
    const db = c.get("db") ?? getDb();
    return c.json(await readBootstrapStatus(db), 200);
  });

  const completeSetup: RouteHandler<typeof postRoute, AppEnv> = async (c) => {
    const db = c.get("db") ?? getDb();
    const { token, ...payload } = c.req.valid("json");
    const ip = c.get("client_ip") ?? "unknown";
    const userAgent = c.req.raw.headers.get("user-agent");

    const rbacIds = await seedBuiltinRolesAndPermissions(db);

    const outcome = await consume(db, rbacIds, payload, {
      token,
      ip,
      user_agent: userAgent,
      ...(deps.probe ? { probe: deps.probe } : {}),
    });

    if (outcome.status === "ok") {
      return c.json(
        {
          tenant_id: outcome.tenant_id,
          user_id: outcome.user_id,
          api_key: outcome.api_key_plaintext,
          api_key_prefix: outcome.api_key_prefix,
        },
        200,
      );
    }

    return setupFailure(c, outcome);
  };
  app.openapi(postRoute, completeSetup);

  app.openapi(browserSetupRoute, async (c) => {
    c.header("cache-control", "no-store");
    if (crossOriginBrowserRequest(c))
      return c.json({ code: "csrf_rejected", message: "cross-origin setup is not allowed" }, 403);
    const { token, admin_password, export_master_key, ...payload } = c.req.valid("json");
    if (!LocalPasswordSchema.safeParse(admin_password).success)
      return c.json(
        {
          code: "invalid_password",
          message:
            "Choose a password of 12 to 1024 characters containing at least one non-whitespace character.",
        },
        400,
      );
    const db = c.get("db") ?? getDb();
    const roles = await seedBuiltinRolesAndPermissions(db);
    const redirectTo = `${cockpitLocation(getConfig().server.public_base_url ?? "")}/`;
    const outcome = await consumeWithCredentials(
      db,
      roles,
      payload,
      {
        token,
        ip: c.get("client_ip") ?? "unknown",
        user_agent: c.req.header("user-agent") ?? null,
        ...(deps.probe ? { probe: deps.probe } : {}),
      },
      async (tx, owner) => {
        const tenantId = owner.tenant_id;
        const userId = owner.user_id;
        await setLocalPassword(tx, { tenantId, userId, password: admin_password });
        const session = await issueBrowserSession({
          db: tx,
          tenantId,
          userId,
          redirectTo,
          via: "self_host_setup",
        });
        if (session.status !== 302) throw new Error("could not open the initial owner session");
        return {
          cookies: session.headers.getSetCookie(),
          ...(export_master_key
            ? { master_key_backup: parseMasterKeyHex(readEnv("MASTER_KEY") ?? "").toString("hex") }
            : {}),
        };
      },
    );
    if (outcome.status === "failed") return setupFailure(c, outcome);
    for (const cookie of outcome.cookies) c.header("set-cookie", cookie, { append: true });
    return c.json(
      {
        redirect_to: redirectTo,
        ...(outcome.master_key_backup ? { master_key_backup: outcome.master_key_backup } : {}),
      },
      200,
    );
  });

  app.openapi(bootstrapStatusRoute, async (c) => {
    const db = c.get("db") ?? getDb();
    const status = await readBootstrapStatus(db);
    return c.json({ ...status, completed: !status.pending }, 200);
  });
  app.openapi(bootstrapCompleteRoute, completeSetup);
}
