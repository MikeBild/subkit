import { afterAll, beforeAll, expect, test } from "bun:test";
import { IntakeApi } from "../../../../clipper/src/api.ts";
import {
  browserLogin,
  refreshSession,
  revokeSession,
} from "../../../../clipper/src/browser-login.ts";
import { setConfigKey } from "../../config/loader.ts";
import { TEST_DB_HOOK_TIMEOUT } from "../../db/tests/setup.ts";
import type { HttpTestServer } from "../../http/tests/setup.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import {
  mintSessionCookie,
  seedSession,
  setupMcpOauthServer,
  teardownMcpOauthServer,
} from "./mcp-oauth-test-helpers.ts";

const nextId = createDeterministicUuidFactory(1);

let ctx: HttpTestServer;
let prior: string;
let cookie: string;
const redirectUri = "https://odefbnmjeehgfbanpaajiaocliccldma.chromiumapp.org/subkit";
beforeAll(async () => {
  const setup = await setupMcpOauthServer("clipper-login");
  ctx = setup.ctx;
  prior = setup.priorBaseUrl;
  await setConfigKey("server.public_base_url", ctx.baseUrl, { force: true });
  cookie =
    "subkit_session=" +
    (await mintSessionCookie({
      session_id: await seedSession(ctx.db, ctx.tenantId, ctx.userId),
      user_id: ctx.userId,
      tenant_id: ctx.tenantId,
    }));
}, TEST_DB_HOOK_TIMEOUT);
afterAll(async () => {
  if (ctx) await teardownMcpOauthServer(ctx, prior);
}, TEST_DB_HOOK_TIMEOUT);

function area() {
  const values: Record<string, unknown> = {};
  return {
    values,
    get: async () => ({ ...values }),
    set: async (next: Record<string, unknown>) => {
      Object.assign(values, next);
    },
    remove: async () => {},
  };
}
test("clipper browser approval, collection, renewal and sign-out use a scoped session", async () => {
  const storage = { local: area(), session: area() };
  const session = await browserLogin(
    ctx.baseUrl,
    {
      getRedirectURL: () => redirectUri,
      async launchWebAuthFlow({ url }) {
        const query = new URL(url).searchParams;
        const authorize = await fetch(url, { headers: { cookie }, redirect: "manual" });
        expect(authorize.status).toBe(200);
        const html = await authorize.text();
        expect(html).toContain('value="subkit:clip"');
        expect(html).not.toContain('value="subkit:login"');
        const csrf = html.match(/name="csrf_token"\s+value="([^"]+)"/)?.[1];
        if (!csrf) throw new Error("Consent missing CSRF token");
        const response = await fetch(`${ctx.baseUrl}/v1/oauth/authorize/decision`, {
          method: "POST",
          headers: { cookie },
          redirect: "manual",
          body: new URLSearchParams({
            csrf_token: csrf,
            client_id: query.get("client_id")!,
            resource: query.get("resource")!,
            redirect_uri: redirectUri,
            state: query.get("state")!,
            scope: "subkit:clip",
            decision: "approve",
          }),
        });
        expect(response.status).toBe(302);
        return response.headers.get("location")!;
      },
    },
    storage,
  );
  expect(JSON.stringify(storage.local.values)).not.toContain(session.accessToken);
  const api = new IntakeApi(ctx.baseUrl, session.accessToken);
  expect((await api.checkConnection()).canCollect).toBe(true);
  const item = await api.request<{ id: string }>("/v1/intake/items", {
    method: "POST",
    body: JSON.stringify({
      client_request_id: nextId(),
      category: "recording",
      title: "Clipper sample",
      source_url: "https://example.test/article",
      captured_at: "2026-10-10T07:00:00Z",
      body: "Example article",
    }),
  });
  expect(item.id).toBeTruthy();
  for (const [method, path] of [
    ["GET", "/v1/vault"],
    ["GET", "/v1/intake/items"],
    ["POST", "/v1/identity/cli-session"],
  ] as const) {
    const res = await fetch(ctx.baseUrl + path, {
      method,
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    expect([401, 403]).toContain(res.status);
  }
  const next = await refreshSession(session);
  expect(next.accessToken).not.toBe(session.accessToken);
  expect((await new IntakeApi(ctx.baseUrl, next.accessToken).checkConnection()).canCollect).toBe(
    true,
  );
  await revokeSession(next);
  await expect(new IntakeApi(ctx.baseUrl, next.accessToken).categories()).rejects.toMatchObject({
    status: 401,
  });
});
