import type { OpenAPIHono } from "@hono/zod-openapi";
import { readJsonBody } from "@shared/read-json-body.ts";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import type { Context } from "hono";
import { z } from "zod";
import {
  accountChoiceCookie,
  authenticateLocalPassword,
  authenticationOptions,
  browserSessionFromRequest,
  clearBrowserSessionCookieForRequest,
  completeAuthentication,
  completeRegistration,
  createApiKeyProvider,
  createOidcProvider,
  isSafeBrowserRedirect,
  issueBrowserSession,
  oidcEndSessionUrl,
  recordAuthFailure,
  registrationOptions,
  revokeBrowserSession,
  signLoginState,
  verifyLoginState,
} from "../../../auth/index.ts";
import { getConfig } from "../../../config/loader.ts";
import { isBrowserLoginProvider } from "../../../config/schema.ts";
import type { Db } from "../../../db/client.ts";
import {
  abandonPendingRegistration,
  clearPendingRegistrationCookie,
} from "../../../identity/index.ts";
import { crossOriginBrowserRequest } from "../../browser-origin.ts";
import type { AppEnv } from "../../openapi.ts";
import { feedbackFormLink } from "../feedback-form-page.ts";
import { parseFormBody } from "../oauth/shared.ts";
import {
  authHtmlResponse,
  localLoginHtmlResponse,
  NEGOTIATED_VARY,
  negotiatedPageResponse,
  renderApiKeyLogin,
  renderErrorPage,
  renderLocalLogin,
  renderLocalSignInRefused,
  renderProviderChoice,
  renderUnavailablePage,
  resolvePageLook,
  wantsHtmlPage,
} from "../oauth/ui.ts";
import passkeyLoginScript from "./passkey-login.browser.js" with { type: "text" };
import { signInPlan } from "./sign-in-facts.ts";

const ApiKeyFormSchema = z.object({
  provider: z.string().min(1),
  login_state: z.string().min(1),
  api_key: z.string().min(1),
});

const LocalPasswordFormSchema = z.object({
  tenant_slug: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().max(1024),
  login_state: z.string().min(1),
});

const PasskeyOptionsSchema = z.object({
  tenant_slug: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  login_state: z.string().min(1),
});
const PasskeyResponseSchema = z.object({
  challenge_id: z.string().uuid(),
  response: z.record(z.string(), z.unknown()),
});

type OidcConfig = {
  protocol: "oidc";
  id: string;
  label: string;
  issuer_url: string;
  client_id: string;
  scopes: string;
  tenant_slug: string;
  product_id?: string | undefined;
  link_by_email?: boolean | undefined;
};

function providers() {
  return [...getConfig().auth.providers]
    .filter(isBrowserLoginProvider)
    .sort(
      (left, right) => Number(left.protocol === "api_key") - Number(right.protocol === "api_key"),
    );
}

const DEFAULT_LOGIN_REDIRECT = "/cockpit";
const ACCOUNT_CONTINUATION = "account";
const ACCOUNT_CONTINUATION_DESTINATION = "/cockpit/chat/new";

function oidcProviders(): OidcConfig[] {
  return providers().filter((provider): provider is OidcConfig => provider.protocol === "oidc");
}

function safeRedirect(raw: string): string | null {
  return isSafeBrowserRedirect(raw, getConfig().server.public_base_url) ? raw : null;
}

function wantsJson(c: Context<AppEnv>): boolean {
  return (c.req.header("accept") ?? "").includes("application/json");
}

const LOCAL_SIGN_IN_DISABLED = "local_sign_in_disabled";

function localSignInRefused(): boolean {
  return getConfig().auth.hosted.enabled;
}

function localSignInRefusal(c: Context<AppEnv>, chooserHref: string): Response {
  if (wantsJson(c)) return c.json({ code: LOCAL_SIGN_IN_DISABLED }, 403);
  return authHtmlResponse(
    renderLocalSignInRefused(chooserHref, resolvePageLook(c.req.raw.headers)),
    403,
  );
}

function browserStateError(
  c: Context<AppEnv>,
  status: 400 | 404,
  code: string,
  retryHref = "/v1/identity/login/start",
): Response {
  if (wantsJson(c)) return c.json({ code }, status);
  return authHtmlResponse(
    renderErrorPage(
      code === "installation_login_requires_oidc" ? code : "state_expired",
      code === "installation_login_requires_oidc" ? "/cockpit" : retryHref,
      resolvePageLook(c.req.raw.headers),
    ),
    status,
  );
}

function oidcProvider(config: OidcConfig, db: Db, installationId?: string) {
  return createOidcProvider({
    db,
    providerId: config.id,
    issuerUrl: config.issuer_url,
    clientId: config.client_id,
    scopes: config.scopes,
    redirectUri: `${getConfig().server.public_base_url}/v1/identity/login/callback`,
    tenantSlug: config.tenant_slug,
    ...(config.product_id ? { productId: config.product_id } : {}),
    ...(config.link_by_email !== undefined ? { linkByEmail: config.link_by_email } : {}),
    ...(installationId ? { installationId } : {}),
  });
}

export function registerLoginRoutes(app: OpenAPIHono<AppEnv>): void {
  app.get("/v1/identity/login/passkey.js", (c) =>
    c.body(passkeyLoginScript, 200, {
      "cache-control": "no-cache",
      "content-type": "application/javascript; charset=utf-8",
      "x-content-type-options": "nosniff",
    }),
  );

  app.get("/v1/identity/login/start", async (c) => {
    const selectedId = c.req.query("provider");
    const existingState = c.req.query("login_state");
    const existingLoginState = await verifyLoginState(existingState ?? "");
    const installationId =
      typeof existingLoginState?.installation_id === "string"
        ? existingLoginState.installation_id
        : undefined;

    if (!selectedId) {
      const soleOidc = oidcProviders();
      if (
        c.req.query("continue") === ACCOUNT_CONTINUATION &&
        !existingLoginState &&
        soleOidc.length === 1
      ) {
        const state = await signLoginState({ redirect_to: ACCOUNT_CONTINUATION_DESTINATION });
        const target = new URL(
          "/v1/identity/login/start",
          getConfig().server.public_base_url || c.req.url,
        );
        target.searchParams.set("provider", soleOidc[0]!.id);
        target.searchParams.set("login_state", state);
        return c.redirect(target.toString(), 302);
      }
      const carried = safeRedirect(String(existingLoginState?.redirect_to ?? ""));
      const requested = safeRedirect(String(c.req.query("redirect_to") ?? ""));
      const redirectTo = carried ?? requested ?? DEFAULT_LOGIN_REDIRECT;
      const state = carried
        ? (existingState ?? "")
        : await signLoginState({ redirect_to: redirectTo });
      const base = getConfig().server.public_base_url;
      const plan = await signInPlan(c, redirectTo, installationId);
      const choices = plan.options.map((option) => ({
        kind: option.kind,
        displayName: option.displayName,
        primary: option.primary,
        href: `${base}/v1/identity/login/start?provider=${encodeURIComponent(option.providerId)}${option.kind === "passkey" ? "&method=passkey" : ""}&login_state=${encodeURIComponent(state)}`,
      }));
      if (choices.length > 0) {
        const look = resolvePageLook(c.req.raw.headers);
        return authHtmlResponse(
          renderProviderChoice(choices, look, feedbackFormLink(look), plan.purpose),
        );
      }
      return wantsHtmlPage(c.req.header("accept"))
        ? negotiatedPageResponse(
            renderUnavailablePage(resolvePageLook(c.req.raw.headers), "login"),
            503,
          )
        : c.json(
            { code: "login_not_configured", message: "no MCP login provider configured" },
            503,
            { vary: NEGOTIATED_VARY },
          );
    }

    const state = existingState ?? "";
    const loginState = existingLoginState;
    if (selectedId === "subkit" && localSignInRefused()) {
      const chooser = existingLoginState
        ? `/v1/identity/login/start?login_state=${encodeURIComponent(state)}`
        : "/v1/identity/login/start";
      return localSignInRefusal(c, chooser);
    }
    if (!loginState && selectedId === "subkit") {
      const fresh = await signLoginState({ redirect_to: DEFAULT_LOGIN_REDIRECT });
      const method = c.req.query("method") === "passkey" ? "&method=passkey" : "";
      return c.redirect(
        `/v1/identity/login/start?provider=subkit${method}&login_state=${encodeURIComponent(fresh)}`,
        302,
      );
    }
    if (!loginState) return c.redirect("/v1/identity/login/start", 302);
    if (selectedId === "subkit") {
      if (installationId) return browserStateError(c, 400, "installation_login_requires_oidc");
      const method = c.req.query("method") === "passkey" ? "passkey" : "password";
      return localLoginHtmlResponse(
        renderLocalLogin(state, resolvePageLook(c.req.raw.headers), method),
      );
    }
    const selected = providers().find((provider) => provider.id === selectedId);
    if (!selected) {
      return browserStateError(
        c,
        404,
        "provider_not_found",
        `/v1/identity/login/start?login_state=${encodeURIComponent(state)}`,
      );
    }

    if (selected.protocol === "api_key") {
      if (installationId) return browserStateError(c, 400, "installation_login_requires_oidc");
      return authHtmlResponse(
        renderApiKeyLogin(
          "/v1/identity/login/start",
          selected.id,
          state,
          undefined,
          resolvePageLook(c.req.raw.headers),
        ),
      );
    }

    const redirectTo = safeRedirect(String(loginState.redirect_to ?? ""));
    if (!redirectTo) return browserStateError(c, 400, "invalid_state");
    const target = new URL(c.req.url);
    target.searchParams.set("redirect_to", redirectTo);
    if (loginState.reauth === true) target.searchParams.set("reauth", "1");
    const handler = oidcProvider(selected, c.get("db"), installationId);
    const cookie = c.req.header("cookie");
    return (
      handler.startLogin?.(new Request(target, cookie ? { headers: { cookie } } : {})) ??
      c.json({ code: "not_supported" }, 500)
    );
  });

  app.post("/v1/identity/login/start", async (c) => {
    const form = await parseFormBody(c.req.raw);
    const parsed = ApiKeyFormSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return c.json({ code: "invalid_request" }, 400);
    const selected = providers().find(
      (provider) => provider.protocol === "api_key" && provider.id === parsed.data.provider,
    );
    if (!selected) return c.json({ code: "provider_not_found" }, 404);
    const loginState = await verifyLoginState(parsed.data.login_state);
    const redirectTo = safeRedirect(String(loginState?.redirect_to ?? ""));
    if (!redirectTo) return c.json({ code: "invalid_state" }, 400);
    const principal = await createApiKeyProvider({ db: c.get("db") }).resolve(
      new Request(c.req.url, { headers: { authorization: `Bearer ${parsed.data.api_key}` } }),
    );
    if (principal?.kind !== "user") {
      const look = resolvePageLook(c.req.raw.headers);
      return authHtmlResponse(
        renderApiKeyLogin(
          "/v1/identity/login/start",
          selected.id,
          parsed.data.login_state,
          apiKeyLoginRefusal(look.locale),
          look,
        ),
        401,
      );
    }
    return issueBrowserSession({
      db: c.get("db"),
      tenantId: principal.tenant_id,
      userId: principal.id,
      redirectTo,
      via: "mcp_api_key",
      metadata: { api_key_id: principal.api_key_id, provider_id: selected.id },
    });
  });

  app.post("/v1/identity/login/password", async (c) => {
    if (crossOriginBrowserRequest(c)) return c.json({ code: "csrf_rejected" }, 403);
    if (localSignInRefused()) return localSignInRefusal(c, "/v1/identity/login/start");
    const form = await parseFormBody(c.req.raw);
    const parsed = LocalPasswordFormSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return c.json({ code: "invalid_request" }, 400);
    const loginState = await verifyLoginState(parsed.data.login_state);
    const redirectTo = safeRedirect(String(loginState?.redirect_to ?? ""));
    if (!redirectTo) return c.json({ code: "invalid_state" }, 400);
    const account = await authenticateLocalPassword(c.get("db"), parsed.data);
    if (!account) {
      recordAuthFailure(c.get("client_ip") ?? "unknown");
      return c.json({ code: "invalid_credentials" }, 401);
    }
    return issueBrowserSession({
      db: c.get("db"),
      tenantId: account.tenantId,
      userId: account.userId,
      ...(account.authIdentityId ? { authIdentityId: account.authIdentityId } : {}),
      redirectTo,
      via: "subkit_password",
      metadata: { provider_id: "subkit" },
    });
  });

  app.post("/v1/identity/passkeys/register/options", async (c) => {
    if (localSignInRefused()) return c.json({ code: LOCAL_SIGN_IN_DISABLED }, 403);
    const principal = c.get("principal");
    if (principal?.kind !== "user") return c.json({ code: "unauthorized" }, 401);
    const account = await c.get("db").query.users.findFirst({
      columns: { email: true },
      where: (users, { and, eq }) =>
        and(eq(users.tenant_id, principal.tenant_id), eq(users.id, principal.id)),
    });
    if (!account) return c.json({ code: "invalid_credentials" }, 401);
    const generated = await registrationOptions(
      c.get("db"),
      { tenantId: principal.tenant_id, userId: principal.id, email: account.email },
      c.req.url,
    );
    return c.json(generated, 200);
  });

  app.post("/v1/identity/passkeys/register/verify", async (c) => {
    if (localSignInRefused()) return c.json({ code: LOCAL_SIGN_IN_DISABLED }, 403);
    const principal = c.get("principal");
    if (principal?.kind !== "user") return c.json({ code: "unauthorized" }, 401);
    const parsed = PasskeyResponseSchema.safeParse(await readJsonBody(c.req));
    if (!parsed.success) return c.json({ code: "invalid_request" }, 400);
    const account = await c.get("db").query.users.findFirst({
      columns: { email: true },
      where: (users, { and, eq }) =>
        and(eq(users.tenant_id, principal.tenant_id), eq(users.id, principal.id)),
    });
    if (!account) return c.json({ code: "invalid_credentials" }, 401);
    try {
      await completeRegistration(
        c.get("db"),
        { tenantId: principal.tenant_id, userId: principal.id, email: account.email },
        c.req.url,
        parsed.data.challenge_id,
        parsed.data.response as unknown as RegistrationResponseJSON,
      );
      return c.json({ verified: true }, 200);
    } catch {
      return c.json({ code: "verification_failed" }, 400);
    }
  });

  app.post("/v1/identity/login/passkey/options", async (c) => {
    if (crossOriginBrowserRequest(c)) return c.json({ code: "csrf_rejected" }, 403);
    if (localSignInRefused()) return c.json({ code: LOCAL_SIGN_IN_DISABLED }, 403);
    const parsed = PasskeyOptionsSchema.safeParse(await readJsonBody(c.req));
    if (!parsed.success) return c.json({ code: "invalid_request" }, 400);
    const loginState = await verifyLoginState(parsed.data.login_state);
    if (!safeRedirect(String(loginState?.redirect_to ?? "")))
      return c.json({ code: "invalid_state" }, 400);
    try {
      return c.json(
        await authenticationOptions(c.get("db"), {
          tenantSlug: parsed.data.tenant_slug,
          email: parsed.data.email,
          loginState: parsed.data.login_state,
          requestUrl: c.req.url,
        }),
      );
    } catch {
      recordAuthFailure(c.get("client_ip") ?? "unknown");
      return c.json({ code: "invalid_credentials" }, 401);
    }
  });

  app.post("/v1/identity/login/passkey/verify", async (c) => {
    if (crossOriginBrowserRequest(c)) return c.json({ code: "csrf_rejected" }, 403);
    if (localSignInRefused()) return c.json({ code: LOCAL_SIGN_IN_DISABLED }, 403);
    const parsed = PasskeyResponseSchema.safeParse(await readJsonBody(c.req));
    if (!parsed.success) return c.json({ code: "invalid_request" }, 400);
    try {
      const verified = await completeAuthentication(
        c.get("db"),
        c.req.url,
        parsed.data.challenge_id,
        parsed.data.response as unknown as AuthenticationResponseJSON,
      );
      const loginState = await verifyLoginState(verified.loginState);
      const redirectTo = safeRedirect(String(loginState?.redirect_to ?? ""));
      if (!redirectTo) return c.json({ code: "invalid_state" }, 400);
      const session = await issueBrowserSession({
        db: c.get("db"),
        tenantId: verified.tenantId,
        userId: verified.userId,
        redirectTo,
        via: "subkit_passkey",
        metadata: { provider_id: "subkit" },
      });
      if (!wantsJson(c) || session.status !== 302) return session;
      const headers = new Headers(session.headers);
      headers.delete("location");
      headers.set("content-type", "application/json");
      headers.set("cache-control", "no-store");
      return new Response(JSON.stringify({ redirect_to: redirectTo }), { status: 200, headers });
    } catch {
      recordAuthFailure(c.get("client_ip") ?? "unknown");
      return c.json({ code: "invalid_credentials" }, 401);
    }
  });

  const finishOidc = async (c: Context<AppEnv>) => {
    const state = c.req.query("state") ?? "";
    const providerId = state.includes(".") ? state.slice(0, state.indexOf(".")) : "";
    if (!providerId) return browserStateError(c, 400, "invalid_state");
    const selected = oidcProviders().find((provider) => provider.id === providerId);
    if (!selected) return browserStateError(c, 400, "provider_not_found");
    const handler = oidcProvider(selected, c.get("db"));
    return handler.finishLogin?.(c.req.raw) ?? c.json({ code: "not_supported" }, 500);
  };
  app.get("/v1/identity/login/callback", finishOidc);

  app.post("/v1/identity/logout", async (c) => {
    const payload = await browserSessionFromRequest(c.req.raw);
    await revokeBrowserSession(c.get("db"), payload, "user_logout");
    const abandoned = await abandonPendingRegistration(c.req.raw, c.get("db"));
    const headers = new Headers({ "cache-control": "no-store" });
    headers.append("set-cookie", clearBrowserSessionCookieForRequest(c.req.raw));
    headers.append("set-cookie", clearPendingRegistrationCookie());
    const signedInWith = payload ? payload.login_provider : abandoned?.login_provider;
    const loginProvider = payload?.installation_id
      ? undefined
      : oidcProviders().find((provider) => provider.id === signedInWith);
    const endSessionUrl = loginProvider
      ? await oidcEndSessionUrl({
          issuerUrl: loginProvider.issuer_url,
          clientId: loginProvider.client_id,
          postLogoutRedirectUri: `${getConfig().server.public_base_url}${DEFAULT_LOGIN_REDIRECT}`,
        })
      : null;
    if (!endSessionUrl) {
      if (loginProvider || abandoned) headers.append("set-cookie", accountChoiceCookie(true));
      return new Response(null, { status: 204, headers });
    }
    return Response.json({ end_session_url: endSessionUrl }, { status: 200, headers });
  });
}

export function apiKeyLoginRefusal(locale: "de" | "en"): string {
  return locale === "de"
    ? "Dieser API-Schlüssel ist ungültig, abgelaufen oder gehört keiner Person. Mit dem Schlüssel eines Systemkontos meldet man sich nicht im Cockpit an."
    : "This API key is invalid, expired, or not owned by a person. A system account's key does not sign in to the Cockpit.";
}
