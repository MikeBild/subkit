import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { type Browser, chromium } from "playwright";
import { tenants, users } from "../db/schema/index.ts";
import { createHttpTestServer, type HttpTestServer } from "../http/tests/setup.ts";
import { signLoginState } from "./browser-session.ts";
import { setLocalPassword } from "./index.ts";

const PASSWORD = "a secure local password";

let ctx: HttpTestServer;
let browser: Browser;
let tenantSlug = "";
let email = "";

beforeAll(async () => {
  ctx = await createHttpTestServer("local-password-browser");
  const [account] = await ctx.db
    .select({ slug: tenants.slug, email: users.email })
    .from(users)
    .innerJoin(tenants, eq(tenants.id, users.tenant_id))
    .where(eq(users.id, ctx.userId));
  if (!account) throw new Error("test account missing");
  tenantSlug = account.slug;
  email = account.email;
  await setLocalPassword(ctx.db, {
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    password: PASSWORD,
  });
  browser = await chromium.launch({ headless: true });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await ctx?.cleanup();
}, 120_000);

async function post(origin: string) {
  return fetch(`${ctx.baseUrl}/v1/identity/login/password`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin },
    body: new URLSearchParams({
      tenant_slug: tenantSlug,
      email,
      password: PASSWORD,
      login_state: await signLoginState({ redirect_to: "/cockpit" }),
    }),
    redirect: "manual",
  });
}

describe("password sign-in form over plain HTTP", () => {
  test("a browser submitting the rendered form sends its own origin and gets signed in", async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${ctx.baseUrl}/v1/identity/login/start?provider=subkit`);
    await page.fill('input[name="tenant_slug"]', tenantSlug);
    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', PASSWORD);
    const [request] = await Promise.all([
      page.waitForRequest(
        (candidate) =>
          candidate.method() === "POST" && candidate.url().endsWith("/v1/identity/login/password"),
      ),
      page.click('#local-password-login button[type="submit"]'),
    ]);
    const response = await request.response();
    expect(await request.headerValue("origin")).toBe(new URL(ctx.baseUrl).origin);
    expect(response?.status()).toBe(302);
    expect(response?.headers().location).toBe("/cockpit");
    await context.close();
  });

  test("a post from another origin or an opaque origin is still refused", async () => {
    for (const origin of ["https://attacker.example", "null"]) {
      const response = await post(origin);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ code: "csrf_rejected" });
    }
    expect((await post(new URL(ctx.baseUrl).origin)).status).toBe(302);
  });
});
