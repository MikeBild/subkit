import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import { type Browser, chromium, type Page } from "playwright";
import {
  browserSessionHeaders,
  createHttpTestServer,
  type HttpTestServer,
} from "../http/tests/setup.ts";
import { testEnv } from "../test-helpers/determinism/env.ts";
import { signLoginState } from "./browser-session.ts";

let ctx: HttpTestServer;
let browser: Browser;
let browserProxy: Server | undefined;

const containerBrowserOrigin = "http://localhost:49085";

function browserUrl(): string {
  if (testEnv.PASSKEY_BROWSER_WS) return ctx.baseUrl.replace("127.0.0.1", "localhost");
  if (testEnv.PASSKEY_BROWSER_CONTAINER === "1") return containerBrowserOrigin;
  return testEnv.PASSKEY_BROWSER_ORIGIN ?? ctx.baseUrl.replace("127.0.0.1", "localhost");
}

async function exposeTestServerToContainer(): Promise<void> {
  if (testEnv.PASSKEY_BROWSER_CONTAINER !== "1") return;
  const upstream = new URL(ctx.baseUrl);
  browserProxy = createServer((request, response) => {
    const upstreamRequest = (
      fetch as unknown as (
        input: RequestInfo | URL,
        init: RequestInit & { duplex?: "half" },
      ) => Promise<Response>
    )(new URL(request.url ?? "/", upstream), {
      method: request.method ?? "GET",
      headers: request.headers as Record<string, string>,
      body:
        request.method === "GET" || request.method === "HEAD"
          ? null
          : (request as unknown as BodyInit),
      redirect: "manual",

      duplex: "half",
    });
    void upstreamRequest
      .then(async (upstreamResponse) => {
        response.writeHead(upstreamResponse.status, Object.fromEntries(upstreamResponse.headers));
        response.end(Buffer.from(await upstreamResponse.arrayBuffer()));
      })
      .catch(() => response.writeHead(502).end());
  });
  await new Promise<void>((resolve, reject) => {
    browserProxy?.once("error", reject);
    browserProxy?.listen(49085, "0.0.0.0", () => resolve());
  });
}

async function post(
  page: Page,
  path: string,
  body?: unknown,
  redirect: RequestRedirect = "manual",
) {
  return page.evaluate(
    async ({ path, body, redirect }) => {
      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json", "x-subkit-csrf": window.name },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect,
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    },
    { path, body, redirect },
  );
}

beforeAll(async () => {
  ctx = await createHttpTestServer("local-passkey");
  if (!testEnv.PASSKEY_BROWSER_WS) await exposeTestServerToContainer();
  browser = testEnv.PASSKEY_CHROMIUM_CDP_URL
    ? await chromium.connectOverCDP(testEnv.PASSKEY_CHROMIUM_CDP_URL)
    : testEnv.PASSKEY_BROWSER_WS
      ? await chromium.connect(testEnv.PASSKEY_BROWSER_WS, { exposeNetwork: "<loopback>" })
      : await chromium.launch({ headless: true });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((resolve) => browserProxy?.close(() => resolve()) ?? resolve());
  await ctx?.cleanup();
}, 120_000);

describe("local passkeys", () => {
  test("registers and uses a virtual authenticator without exposing the password fallback", async () => {
    const context = await browser.newContext();
    await context.addInitScript(() => localStorage.setItem("sk-cockpit-locale", "de"));
    const cdp = await context.newCDPSession(await context.newPage());
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    const page = context.pages()[0]!;
    const headers = await browserSessionHeaders(ctx, ctx.userId);
    if (!headers.cookie) throw new Error("test browser session did not issue a cookie");
    const [cookie] = headers.cookie.split(";");
    const [name, value] = cookie!.split("=");
    await context.addCookies([{ name: name!, value: value!, url: browserUrl(), httpOnly: true }]);
    await page.goto(`${browserUrl()}/health`);
    await page.evaluate((csrf) => {
      window.name = csrf;
    }, headers["x-subkit-csrf"]!);

    await page.goto(`${browserUrl()}/cockpit/settings?area=profile`);
    await page.getByTestId("setup-skip").click();
    const addPasskey = page.getByTestId("settings-profile-passkey-add");
    await addPasskey.waitFor({ state: "visible" });
    expect(await addPasskey.isVisible()).toBe(true);
    await page.route(
      "**/v1/identity/passkeys/register/options",
      (route) => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
      { times: 1 },
    );
    await addPasskey.click();
    await page.getByTestId("settings-question-profile-passkey").getByRole("alert").waitFor();
    await addPasskey.click();
    const passkeyAdded = page.getByTestId("settings-profile-passkey-added");
    await passkeyAdded.waitFor({ state: "visible" });
    expect(await passkeyAdded.isVisible()).toBe(true);
    await context.clearCookies();

    const state = await signLoginState({ redirect_to: "/cockpit" });
    const account = await ctx.db.query.users.findFirst({
      columns: { email: true },
      where: (users, { eq }) => eq(users.id, ctx.userId),
    });
    if (!account) throw new Error("missing test user");
    const loginOptions = await post(page, "/v1/identity/login/passkey/options", {
      tenant_slug: `t-local-passkey`,
      email: account.email,
      login_state: state,
    });
    expect(loginOptions.status).toBe(200);
    const assertion = await page.evaluate(
      async (options) => {
        const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(options);
        const credential = await navigator.credentials.get({ publicKey });
        if (!(credential instanceof PublicKeyCredential)) throw new Error("no passkey assertion");
        return credential.toJSON();
      },
      (loginOptions.body as { options: PublicKeyCredentialRequestOptionsJSON }).options,
    );
    const signedIn = await post(
      page,
      "/v1/identity/login/passkey/verify",
      {
        challenge_id: (loginOptions.body as { challenge_id: string }).challenge_id,
        response: assertion,
      },
      "follow",
    );
    expect(signedIn.status).toBe(200);
    expect((await context.cookies()).some((cookie) => cookie.name === "subkit_session")).toBe(true);
    await context.close();
  }, 120_000);
});
