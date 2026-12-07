import { afterEach, beforeAll, describe, expect, mock, spyOn, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import { signLoginState, verifyLoginState } from "../../../auth/index.ts";
import * as loader from "../../../config/loader.ts";
import type { AppEnv } from "../../openapi.ts";
import { apiKeyLoginRefusal, registerLoginRoutes } from "./login.ts";

beforeAll(async () => {
  try {
    loader.getConfig();
  } catch {
    await loader.loadConfig({
      env: { DATABASE_URL: "postgres://placeholder/login-test", NODE_ENV: "test" },
      configPathOverride: join(
        mkdtempSync(join(tmpdir(), "subkit-cfg-login-")),
        "subkit.config.json",
      ),
    });
  }
});

afterEach(() => {
  mock.restore();
});

function withoutProviders(): OpenAPIHono<AppEnv> {
  const real = loader.getConfig();
  spyOn(loader, "getConfig").mockReturnValue({
    ...real,
    auth: { ...real.auth, providers: [] },
  });
  const app = new OpenAPIHono<AppEnv>();
  registerLoginRoutes(app);
  return app;
}

describe("a sign-in with no provider configured", () => {
  test("an API client keeps the error envelope", async () => {
    const res = await withoutProviders().request("http://127.0.0.1/v1/identity/login/start", {
      headers: { accept: "application/json" },
    });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { code: string }).code).toBe("login_not_configured");
    expect(res.headers.get("vary")).toBe("Accept, Cookie");
  });

  test("a browser gets the designed page with its one way out", async () => {
    const res = await withoutProviders().request("http://127.0.0.1/v1/identity/login/start", {
      headers: { accept: "text/html", cookie: "sk_locale=de" },
    });
    expect(res.status).toBe(503);
    expect(res.headers.get("vary")).toBe("Accept, Cookie");
    const html = await res.text();
    expect(html).toContain("Anmeldung nicht eingerichtet");
    expect(html.match(/<a\s/g)?.length).toBe(1);
    expect(html).toContain('href="/"');
  });
});

test("a refused API key is explained in the page's language", () => {
  expect(apiKeyLoginRefusal("de")).toContain("API-Schlüssel ist ungültig");
  expect(apiKeyLoginRefusal("de")).not.toMatch(/invalid|expired|owned/);
  expect(apiKeyLoginRefusal("en")).toContain("not owned by a person");
});

test("installed API-key sign-in explains the OIDC requirement and offers the regular Cockpit", async () => {
  const real = loader.getConfig();
  spyOn(loader, "getConfig").mockReturnValue({
    ...real,
    auth: {
      ...real.auth,
      providers: [{ protocol: "api_key", id: "api-key", label: "SubKit API key" }],
    },
  });
  const installationId = "11111111-1111-4111-8111-111111111111";
  const state = await signLoginState({
    installation_id: installationId,
    redirect_to: `/cockpit/i/${installationId}/`,
  });
  const app = new OpenAPIHono<AppEnv>();
  registerLoginRoutes(app);
  const response = await app.request(
    `http://127.0.0.1/v1/identity/login/start?provider=api-key&login_state=${encodeURIComponent(state)}`,
    { headers: { accept: "text/html", cookie: "sk_locale=de" } },
  );
  expect(response.status).toBe(400);
  const html = await response.text();
  expect(html).toContain("bestehendes OIDC-Konto");
  expect(html).toContain("Cockpit im Browser öffnen");
  expect(html).toContain('href="/cockpit"');
  expect(html).not.toContain("Anmeldeversuch ist abgelaufen");
  expect(response.headers.get("set-cookie")).toBeNull();
});

test("a direct browser entry keeps a safe return target through provider selection", async () => {
  const real = loader.getConfig();
  spyOn(loader, "getConfig").mockReturnValue({
    ...real,
    auth: {
      ...real.auth,
      providers: [{ protocol: "api_key", id: "api-key", label: "SubKit API key" }],
    },
  });
  const app = new OpenAPIHono<AppEnv>();
  registerLoginRoutes(app);
  const target = "/cockpit/chat/new?prompt=Start here";
  const response = await app.request(
    `http://127.0.0.1/v1/identity/login/start?redirect_to=${encodeURIComponent(target)}`,
  );
  expect(response.status).toBe(200);
  const html = await response.text();
  const href = html.match(/href="([^"?]+\?[^" ]*login_state=[^"]+)"/)?.[1];
  if (!href) throw new Error("provider choice did not carry a login state");
  const state = new URL(href.replaceAll("&amp;", "&"), "http://127.0.0.1").searchParams.get(
    "login_state",
  );
  expect((await verifyLoginState(state ?? ""))?.redirect_to).toBe(target);
});

test("a fresh account continuation starts the sole OIDC provider on the public origin with a fixed chat return", async () => {
  const real = loader.getConfig();
  spyOn(loader, "getConfig").mockReturnValue({
    ...real,
    server: { ...real.server, public_base_url: "https://cloud.example.test" },
    auth: {
      ...real.auth,
      providers: [
        {
          protocol: "oidc",
          id: "hosted-account",
          label: "Hosted account",
          issuer_url: "https://identity.example.test",
          client_id: "fixture-client",
          scopes: "openid email profile",
          tenant_slug: "hosted",
        },
      ],
    },
  });
  const app = new OpenAPIHono<AppEnv>();
  registerLoginRoutes(app);
  const response = await app.request("http://127.0.0.1/v1/identity/login/start?continue=account");
  expect(response.status).toBe(302);
  const target = new URL(response.headers.get("location") ?? "");
  expect(target.origin).toBe("https://cloud.example.test");
  expect(target.pathname).toBe("/v1/identity/login/start");
  expect(target.searchParams.get("provider")).toBe("hosted-account");
  expect((await verifyLoginState(target.searchParams.get("login_state") ?? ""))?.redirect_to).toBe(
    "/cockpit/chat/new",
  );
});

test("account continuation never replaces an explicit signed journey or an ambiguous provider choice", async () => {
  const real = loader.getConfig();
  const providers = [
    {
      protocol: "oidc" as const,
      id: "first",
      label: "First",
      issuer_url: "https://first.example.test",
      client_id: "fixture-client",
      scopes: "openid",
      tenant_slug: "hosted",
    },
    {
      protocol: "oidc" as const,
      id: "second",
      label: "Second",
      issuer_url: "https://second.example.test",
      client_id: "fixture-client",
      scopes: "openid",
      tenant_slug: "hosted",
    },
  ];
  spyOn(loader, "getConfig").mockReturnValue({ ...real, auth: { ...real.auth, providers } });
  const app = new OpenAPIHono<AppEnv>();
  registerLoginRoutes(app);
  const signed = await signLoginState({ redirect_to: "/cockpit/i/fixture/" });
  const signedResponse = await app.request(
    `http://127.0.0.1/v1/identity/login/start?continue=account&login_state=${encodeURIComponent(signed)}`,
  );
  expect(signedResponse.status).toBe(200);
  const signedHtml = await signedResponse.text();
  const signedHref = signedHtml.match(/href="([^" ]*login_state=[^"]+)"/)?.[1];
  const carried = new URL(signedHref?.replaceAll("&amp;", "&") ?? "", "http://127.0.0.1");
  expect((await verifyLoginState(carried.searchParams.get("login_state") ?? ""))?.redirect_to).toBe(
    "/cockpit/i/fixture/",
  );
  const ambiguousResponse = await app.request(
    "http://127.0.0.1/v1/identity/login/start?continue=account",
  );
  expect(ambiguousResponse.status).toBe(200);
  const ambiguousHtml = await ambiguousResponse.text();
  expect(ambiguousHtml).toContain("provider=first");
  expect(ambiguousHtml).toContain("provider=second");
});

function withAccountAndApiKey(): OpenAPIHono<AppEnv> {
  const real = loader.getConfig();
  spyOn(loader, "getConfig").mockReturnValue({
    ...real,
    auth: {
      ...real.auth,
      providers: [
        { protocol: "api_key", id: "api-key", label: "SubKit API key" },
        {
          protocol: "oidc",
          id: "hosted-account",
          label: "Hosted account",
          issuer_url: "https://identity.example.test",
          client_id: "fixture-client",
          scopes: "openid email profile",
          tenant_slug: "hosted",
        },
      ],
    },
  });
  const app = new OpenAPIHono<AppEnv>();
  registerLoginRoutes(app);
  return app;
}

function shownButtons(html: string): string[] {
  return [...html.matchAll(/data-testid="(auth-provider-[a-z-]+)"[^>]*>([^<]*)</g)].map(
    (match) => `${match[1]}: ${match[2]}`,
  );
}

async function chooser(state: string | null): Promise<string> {
  const query = state ? `?login_state=${encodeURIComponent(state)}` : "";
  const response = await withAccountAndApiKey().request(
    `http://127.0.0.1/v1/identity/login/start${query}`,
    { headers: { accept: "text/html", cookie: "sk_locale=en" } },
  );
  return response.text();
}

test("the chooser offers the account first and the API key second, and no local account without a database", async () => {
  const html = await chooser(null);
  expect(shownButtons(html)).toEqual([
    "auth-provider-sso: Sign in with an account",
    "auth-provider-api-key: Sign in with API key",
  ]);
  expect(html).toContain("You are signed out. Choose how to sign in to SubKit.");
});

test("an installed app is only offered the account sign-in that can renew it", async () => {
  const installationId = "11111111-1111-4111-8111-111111111111";
  const html = await chooser(
    await signLoginState({
      installation_id: installationId,
      redirect_to: `/cockpit/i/${installationId}/`,
    }),
  );
  expect(shownButtons(html)).toEqual(["auth-provider-sso: Sign in with an account"]);
  expect(html).toContain("Your session in this installed app has ended. Sign in to continue.");
});

test("an OAuth client asking for access is mentioned before the sign-in", async () => {
  const html = await chooser(
    await signLoginState({
      redirect_to: "/v1/oauth/authorize?client_id=probe&response_type=code",
    }),
  );
  expect(html).toContain("An app is requesting access to SubKit.");
});

test("the email and password page stays reachable by its direct address without a sign-in state", async () => {
  const response = await withAccountAndApiKey().request(
    "http://127.0.0.1/v1/identity/login/start?provider=subkit",
  );
  expect(response.status).toBe(302);
  const target = new URL(response.headers.get("location") ?? "", "http://127.0.0.1");
  expect(target.searchParams.get("provider")).toBe("subkit");
  expect((await verifyLoginState(target.searchParams.get("login_state") ?? ""))?.redirect_to).toBe(
    "/cockpit",
  );
});

function hostedWithAccount(): OpenAPIHono<AppEnv> {
  const real = loader.getConfig();
  spyOn(loader, "getConfig").mockReturnValue({
    ...real,
    auth: {
      ...real.auth,
      hosted: { ...real.auth.hosted, enabled: true },
      providers: [
        {
          protocol: "oidc",
          id: "hosted-account",
          label: "Hosted account",
          issuer_url: "https://identity.example.test",
          client_id: "fixture-client",
          scopes: "openid email profile",
          tenant_slug: "hosted",
        },
      ],
    },
  });
  const app = new OpenAPIHono<AppEnv>();
  registerLoginRoutes(app);
  return app;
}

describe("a hosted deployment refuses local sign-in", () => {
  test("the email and password page and its passkey variant are refused with a way back", async () => {
    const state = await signLoginState({ redirect_to: "/cockpit" });
    for (const method of ["", "&method=passkey"]) {
      const response = await hostedWithAccount().request(
        `http://127.0.0.1/v1/identity/login/start?provider=subkit${method}&login_state=${encodeURIComponent(state)}`,
        { headers: { accept: "text/html", cookie: "sk_locale=en" } },
      );
      expect(response.status).toBe(403);
      const html = await response.text();
      expect(html).toContain("Sign in with your account.");
      expect(html).not.toContain('name="password"');
      expect(html).toContain(
        `href="/v1/identity/login/start?login_state=${encodeURIComponent(state)}"`,
      );
    }
  });

  test("the direct address without a sign-in state is refused too", async () => {
    const response = await hostedWithAccount().request(
      "http://127.0.0.1/v1/identity/login/start?provider=subkit",
      { headers: { accept: "application/json" } },
    );
    expect(response.status).toBe(403);
    expect(((await response.json()) as { code: string }).code).toBe("local_sign_in_disabled");
  });

  test("password and passkey submissions are refused before any account lookup", async () => {
    const app = hostedWithAccount();
    const state = await signLoginState({ redirect_to: "/cockpit" });
    const password = await app.request("http://127.0.0.1/v1/identity/login/password", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "text/html",
        cookie: "sk_locale=en",
      },
      body: new URLSearchParams({
        tenant_slug: "hosted",
        email: "person@example.test",
        password: "a long enough password",
        login_state: state,
      }),
    });
    expect(password.status).toBe(403);
    expect(await password.text()).toContain('data-testid="auth-account-sign-in"');
    for (const path of ["options", "verify"]) {
      const response = await app.request(`http://127.0.0.1/v1/identity/login/passkey/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ tenant_slug: "hosted", email: "person@example.test" }),
      });
      expect(response.status).toBe(403);
      expect(((await response.json()) as { code: string }).code).toBe("local_sign_in_disabled");
    }
  });

  test("adding a passkey is refused", async () => {
    const app = hostedWithAccount();
    for (const path of ["options", "verify"]) {
      const response = await app.request(`http://127.0.0.1/v1/identity/passkeys/register/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: "{}",
      });
      expect(response.status).toBe(403);
      expect(((await response.json()) as { code: string }).code).toBe("local_sign_in_disabled");
    }
  });

  test("the chooser shows only the account provider", async () => {
    const response = await hostedWithAccount().request("http://127.0.0.1/v1/identity/login/start", {
      headers: { accept: "text/html", cookie: "sk_locale=en" },
    });
    expect(shownButtons(await response.text())).toEqual([
      "auth-provider-sso: Sign in with an account",
    ]);
  });
});
