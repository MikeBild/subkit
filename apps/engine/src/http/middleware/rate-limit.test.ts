import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import type { AppEnv } from "../openapi.ts";
import { cockpitBundleAssetRead, rateLimitMiddleware } from "./rate-limit.ts";

describe("rateLimitMiddleware", () => {
  const principal: ResolvedPrincipal = {
    provider: "api_key",
    kind: "system_account",
    id: "system-account-1",
    tenant_id: "tenant-1",
    roles: ["admin"],
  };

  test("does not consume the anonymous IP budget for authenticated principals", async () => {
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      await next();
    });
    app.use("*", rateLimitMiddleware({ max: 1, windowMs: 60_000 }));
    app.get("/", (c) => c.text("ok"));

    for (let request = 0; request < 3; request++) {
      const response = await app.request("http://localhost/", {
        headers: { "x-real-ip": "203.0.113.5" },
      });
      expect(response.status).toBe(200);
    }
  });

  test("continues to limit anonymous requests by IP", async () => {
    const app = new Hono<AppEnv>();
    app.use("*", rateLimitMiddleware({ max: 1, windowMs: 60_000 }));
    app.get("/", (c) => c.text("ok"));

    const first = await app.request("http://localhost/", {
      headers: { "x-real-ip": "203.0.113.5" },
    });
    const second = await app.request("http://localhost/", {
      headers: { "x-real-ip": "203.0.113.5" },
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    expect(second.headers.get("retry-after")).toBe("60");
  });
});

describe("bug #1454: cold Cockpit loads exhaust the anonymous budget with bundle assets", () => {
  const ip = { "x-real-ip": "203.0.113.9" };

  function limitedApp(): Hono<AppEnv> {
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("client_ip", c.req.header("x-real-ip") ?? "unknown");
      await next();
    });
    app.use("*", rateLimitMiddleware({ max: 2, windowMs: 60_000, assets: { max: 5 } }));
    app.on(["GET", "HEAD", "POST"], "/cockpit/assets/:name", (c) => c.text("asset"));
    app.get("/cockpit/settings", (c) => c.text("shell"));
    app.get("/v1/me", (c) => c.text("api"));
    return app;
  }

  test("bundle assets do not consume the anonymous page and API budget", async () => {
    const app = limitedApp();
    for (let request = 0; request < 5; request++) {
      const asset = await app.request(`http://localhost/cockpit/assets/chunk-${request}.js`, {
        headers: ip,
      });
      expect(asset.status).toBe(200);
    }
    expect((await app.request("http://localhost/cockpit/settings", { headers: ip })).status).toBe(
      200,
    );
    expect((await app.request("http://localhost/v1/me", { headers: ip })).status).toBe(200);
    const third = await app.request("http://localhost/v1/me", { headers: ip });
    expect(third.status).toBe(429);
    expect(third.headers.get("retry-after")).toBe("60");
  });

  test("bundle assets have their own bounded budget per client", async () => {
    const app = limitedApp();
    for (let request = 0; request < 5; request++) {
      const asset = await app.request("http://localhost/cockpit/assets/index.js", {
        method: request % 2 === 0 ? "GET" : "HEAD",
        headers: ip,
      });
      expect(asset.status).toBe(200);
    }
    const sixth = await app.request("http://localhost/cockpit/assets/index.js", { headers: ip });
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get("retry-after")).toBe("60");
    expect(await sixth.json()).toEqual({
      code: "rate_limit_exceeded",
      message: "too many requests",
    });
    const otherClient = await app.request("http://localhost/cockpit/assets/index.js", {
      headers: { "x-real-ip": "203.0.113.10" },
    });
    expect(otherClient.status).toBe(200);
    expect((await app.request("http://localhost/v1/me", { headers: ip })).status).toBe(200);
  });

  test("only reads of bundle asset paths use the asset budget", async () => {
    const app = limitedApp();
    const general = [
      () =>
        app.request("http://localhost/cockpit/assets/index.js", { method: "POST", headers: ip }),
      () => app.request("http://localhost/cockpit/settings", { headers: ip }),
    ];
    for (const send of general) expect((await send()).status).toBe(200);
    expect(
      (
        await app.request("http://localhost/cockpit/assets/index.js", {
          method: "POST",
          headers: ip,
        })
      ).status,
    ).toBe(429);
    expect((await app.request("http://localhost/v1/me", { headers: ip })).status).toBe(429);
    expect(
      (await app.request("http://localhost/cockpit/assets/index.js", { headers: ip })).status,
    ).toBe(200);
  });
});

describe("cockpitBundleAssetRead", () => {
  test("matches only GET and HEAD of a single hashed bundle file", () => {
    expect(cockpitBundleAssetRead("GET", "/cockpit/assets/cockpit-GVjrWvrI.js")).toBe(true);
    expect(cockpitBundleAssetRead("HEAD", "/cockpit/assets/index-a.css")).toBe(true);
    expect(cockpitBundleAssetRead("POST", "/cockpit/assets/index-a.css")).toBe(false);
    expect(cockpitBundleAssetRead("GET", "/cockpit/assets/")).toBe(false);
    expect(cockpitBundleAssetRead("GET", "/cockpit/assets/nested/file.js")).toBe(false);
    expect(cockpitBundleAssetRead("GET", "/cockpit/assets/../index.html")).toBe(false);
    expect(cockpitBundleAssetRead("GET", "/cockpit/assets/%2e%2e")).toBe(false);
    expect(cockpitBundleAssetRead("GET", "/cockpit/settings")).toBe(false);
    expect(cockpitBundleAssetRead("GET", "/cockpit/i/abc/assets/index.js")).toBe(false);
    expect(cockpitBundleAssetRead("GET", "/v1/cockpit/assets/index.js")).toBe(false);
  });
});
