import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { type ServerType, serve } from "@hono/node-server";
import { eq } from "drizzle-orm";
import { auditLog } from "../../db/schema/audit.ts";
import { apiKeys, sessions, tenants } from "../../db/schema/identity.ts";
import { localPasswordCredentials } from "../../db/schema/local-password.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import * as bootstrap from "../../onboarding/bootstrap.ts";
import { _resetRateLimitForTests } from "../../onboarding/bootstrap.ts";
import { startBootstrapTestRuntime } from "../../test-helpers/bootstrap-runtime.ts";
import { TEST_MASTER_KEY } from "../../test-helpers/determinism/env.ts";
import { createOpenApiApp } from "../openapi.ts";
import { buildDefaultRegistry, createApp } from "../server.ts";
import { registerSetupRoute } from "./setup.ts";

interface Ctx {
  testDb: TestDb;
  baseUrl: string;
  cleanup: () => Promise<void>;
}

let ctx: Ctx;
let stopRuntime: () => Promise<void>;

async function startServer(
  testDb: TestDb,
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const registry = buildDefaultRegistry(testDb.db);
  const app = createApp({ db: testDb.db, registry });
  const server: ServerType = serve({
    fetch: app.fetch,
    port: 0,
    hostname: "127.0.0.1",
  });
  const addr = (server as unknown as { address: () => { port: number } | null }).address();
  if (!addr || typeof addr !== "object") throw new Error("no port");
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        (server as unknown as { close: (cb: () => void) => void }).close(() => resolve());
      }),
  };
}

beforeEach(async () => {
  const testDb = await createTestDb("http-setup");
  stopRuntime = await startBootstrapTestRuntime(testDb);
  _resetRateLimitForTests();
  const { baseUrl, close } = await startServer(testDb);
  ctx = {
    testDb,
    baseUrl,
    cleanup: async () => {
      await close();
      await stopRuntime();
      await testDb.cleanup();
    },
  };
});

afterEach(async () => {
  await ctx.cleanup();
});

async function mintToken(): Promise<string> {
  const result = await bootstrap.run(ctx.testDb.db, {
    stdout: { write: () => undefined },
  });
  if (result.status !== "minted" || !result.plaintext_token) {
    throw new Error("failed to mint token in test setup");
  }
  return result.plaintext_token;
}

describe("setup link", () => {
  test("preserves the encoded token in a same-origin browser fragment", async () => {
    const token = "a+&/=".repeat(16);
    const res = await fetch(`${ctx.baseUrl}/setup?${new URLSearchParams({ token })}`, {
      redirect: "manual",
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    const target = new URL(res.headers.get("location")!, ctx.baseUrl);
    expect(target.pathname).toBe("/cockpit/setup");
    expect(target.search).toBe("");
    expect(new URLSearchParams(target.hash.slice(1)).get("token")).toBe(token);
  });
});

describe("GET /v1/setup", () => {
  test("returns pending=true on a fresh install", async () => {
    const res = await fetch(`${ctx.baseUrl}/v1/setup`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { pending: boolean };
    expect(body.pending).toBe(true);
  });

  test("returns pending=false after bootstrap completes", async () => {
    const token = await mintToken();
    await fetch(`${ctx.baseUrl}/v1/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token,
        admin_email: "ops@example.com",
        tenant_name: "Acme",
        llm_provider: "mock",
        llm_api_key: "x",
      }),
    });
    const res = await fetch(`${ctx.baseUrl}/v1/setup`);
    const body = (await res.json()) as { pending: boolean };
    expect(body.pending).toBe(false);
  });
});

describe("common bootstrap aliases", () => {
  test("GET /v1/bootstrap/status reports pending and completed explicitly", async () => {
    const pending = await fetch(`${ctx.baseUrl}/v1/bootstrap/status`);
    expect(pending.status).toBe(200);
    expect(await pending.json()).toMatchObject({
      pending: true,
      completed: false,
      token_expired: false,
    });
  });

  test("POST /v1/bootstrap/complete consumes the same one-time bootstrap key", async () => {
    const token = await mintToken();
    const complete = await fetch(`${ctx.baseUrl}/v1/bootstrap/complete`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token,
        admin_email: "bootstrap@example.com",
        tenant_name: "Bootstrap Alias",
        llm_provider: "mock",
        llm_api_key: "mock",
      }),
    });
    expect(complete.status).toBe(200);
    expect(await complete.json()).toMatchObject({
      api_key: expect.stringMatching(/^wf_live_/),
    });

    const status = await fetch(`${ctx.baseUrl}/v1/bootstrap/status`);
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({
      pending: false,
      completed: true,
    });
  });
});

describe("browser first-run setup", () => {
  test.each([false, true])(
    "signs the owner in once with explicit backup choice %s",
    async (exportMasterKey) => {
      const token = await mintToken();
      const password = "a long fixture-only password";
      const submit = (admin_password: string, origin = ctx.baseUrl) =>
        fetch(`${ctx.baseUrl}/v1/setup/browser`, {
          method: "POST",
          headers: { "content-type": "application/json", origin },
          body: JSON.stringify({
            token,
            admin_password,
            export_master_key: exportMasterKey,
            admin_email: "owner@example.test",
            tenant_name: "Browser Setup",
            llm_provider: "mock",
            llm_api_key: "fixture",
          }),
        });
      expect((await submit(password, "https://other.example")).status).toBe(403);
      expect((await submit("short")).status).toBe(400);
      const completed = await submit(password);
      expect(completed.status).toBe(200);
      expect(await completed.json()).toEqual({
        redirect_to: "/cockpit/",
        ...(exportMasterKey ? { master_key_backup: TEST_MASTER_KEY } : {}),
      });
      expect(completed.headers.get("cache-control")).toBe("no-store");
      expect(
        completed.headers.getSetCookie().some((cookie) => cookie.startsWith("subkit_session=")),
      ).toBe(true);
      expect((await submit(password)).status).toBe(410);
      const [credential] = await ctx.testDb.db.select().from(localPasswordCredentials);
      expect(credential?.password_hash).toMatch(/^\$argon2id\$/);
      expect(await Bun.password.verify(password, credential!.password_hash)).toBe(true);
      expect(
        await ctx.testDb.db
          .select()
          .from(sessions)
          .where(eq(sessions.user_id, credential!.user_id)),
      ).toHaveLength(1);
      expect(
        await ctx.testDb.db
          .select()
          .from(apiKeys)
          .where(eq(apiKeys.tenant_id, credential!.tenant_id)),
      ).toHaveLength(0);
    },
  );
});

describe("POST /v1/setup", () => {
  test("creates the first workspace without model credentials", async () => {
    const token = await mintToken();
    const res = await fetch(`${ctx.baseUrl}/v1/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token,
        admin_email: "ops@example.com",
        tenant_name: "Keyless workspace",
      }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ api_key: expect.stringMatching(/^wf_live_/) });
  }, 20_000);

  test("explicit invalid AI settings return a field error for both inputs", async () => {
    const response = await fetch(`${ctx.baseUrl}/v1/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token: await mintToken(),
        admin_email: "owner@example.test",
        tenant_name: "test",
        llm_provider: "unsupported",
        llm_api_key: 42,
      }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "bad_request",
      details: {
        fieldErrors: { llm_provider: [expect.any(String)], llm_api_key: [expect.any(String)] },
      },
    });
  });

  test("rejects incomplete model credentials", async () => {
    const token = await mintToken();
    const res = await fetch(`${ctx.baseUrl}/v1/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token,
        admin_email: "ops@example.com",
        tenant_name: "Incomplete model setup",
        llm_provider: "anthropic",
      }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "validation_failed",
      message: "Supply the API key.",
    });
  }, 20_000);

  test("happy path returns 200 + admin api key + writes audit row", async () => {
    const token = await mintToken();
    const res = await fetch(`${ctx.baseUrl}/v1/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token,
        admin_email: "ops@example.com",
        tenant_name: "Acme Corp",
        llm_provider: "mock",
        llm_api_key: "sk-ant-test",
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      tenant_id: string;
      user_id: string;
      api_key: string;
      api_key_prefix: string;
    };
    expect(body.api_key).toMatch(/^wf_live_/);
    expect(body.api_key.startsWith(body.api_key_prefix)).toBe(true);

    const completed = await ctx.testDb.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "setup.completed"));
    expect(completed.length).toBe(1);
  });

  test("second call returns 410 Gone", async () => {
    const token = await mintToken();
    await fetch(`${ctx.baseUrl}/v1/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token,
        admin_email: "ops@example.com",
        tenant_name: "Acme",
        llm_provider: "mock",
        llm_api_key: "x",
      }),
    });
    _resetRateLimitForTests();
    const res = await fetch(`${ctx.baseUrl}/v1/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token,
        admin_email: "ops2@example.com",
        tenant_name: "Acme2",
        llm_provider: "mock",
        llm_api_key: "y",
      }),
    });
    expect(res.status).toBe(410);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("gone");
  });

  test("invalid token returns 401", async () => {
    await mintToken();
    const res = await fetch(`${ctx.baseUrl}/v1/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token: "0".repeat(64),
        admin_email: "ops@example.com",
        tenant_name: "Acme",
        llm_provider: "mock",
        llm_api_key: "x",
      }),
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("invalid_token");
  });

  test("malformed payload returns 400 from Zod's defaultHook", async () => {
    await mintToken();
    const res = await fetch(`${ctx.baseUrl}/v1/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token: "abc",
        admin_email: "not-an-email",
        tenant_name: "",
        llm_provider: "anthropic",
        llm_api_key: "",
      }),
    });
    expect(res.status).toBe(400);
  });
});

describe("POST /v1/setup — a first start already running", () => {
  test("answers 409 in_progress while another attempt holds the bootstrap", async () => {
    const token = await mintToken();
    let release: () => void = () => {};
    let entered: () => void = () => {};
    const probing = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const app = createOpenApiApp();
    app.use("*", async (c, next) => {
      c.set("db", ctx.testDb.db);
      await next();
    });
    registerSetupRoute(app, {
      probe: async () => {
        entered();
        await held;
        return { ok: true, model: null };
      },
    });
    const body = JSON.stringify({
      token,
      admin_email: "ops@example.com",
      tenant_name: "Acme",
      llm_provider: "anthropic",
      llm_api_key: "sk-ant-key",
    });
    const request = (ip: string) =>
      app.request("/v1/setup", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body,
      });
    const first = request("10.0.1.1");
    await probing;
    const second = await request("10.0.1.2");
    expect(second.status).toBe(409);
    expect(((await second.json()) as { code: string }).code).toBe("in_progress");
    release();
    expect((await first).status).toBe(200);
  });
});

describe("POST /v1/setup — a key the provider refuses", () => {
  const refusing = async () => ({
    ok: false as const,
    model: "probe-model",
    code: "key_rejected" as const,
    reason: "anthropic rejected the API key (HTTP 401)",
  });

  function appWithRefusingProbe() {
    const app = createOpenApiApp();
    app.use("*", async (c, next) => {
      c.set("db", ctx.testDb.db);
      await next();
    });
    registerSetupRoute(app, { probe: refusing });
    return app;
  }

  for (const path of ["/v1/setup", "/v1/bootstrap/complete"]) {
    test(`${path} answers 422 llm_unreachable and saves nothing`, async () => {
      const token = await mintToken();
      const res = await appWithRefusingProbe().request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token,
          admin_email: "ops@example.com",
          tenant_name: "Acme",
          llm_provider: "anthropic",
          llm_api_key: "sk-ant-wrong",
        }),
      });
      expect(res.status).toBe(422);
      const body = (await res.json()) as { code: string; message: string; hint?: string };
      expect(body.code).toBe("llm_unreachable");
      expect(body.message).toContain("rejected the API key");
      expect(body.hint).toContain("nothing was saved");
      expect(await ctx.testDb.db.select().from(tenants)).toHaveLength(0);
    });
  }
});
