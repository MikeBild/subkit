import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { HANDOVER_LABELS } from "@shared/i18n/handover-labels.ts";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import { createConversation } from "../../apps/engine/src/conversations/service/index.ts";
import { deviceAllowances } from "../../apps/engine/src/db/schema/index.ts";
import {
  enroll,
  harness,
  setUpDeviceRunner,
  tearDownDeviceRunner,
} from "../../apps/engine/src/http/tests/device-runner-fixtures.ts";
import { browserSessionHeaders } from "../../apps/engine/src/http/tests/setup.ts";
import { getMockProvider, resetMockProvider } from "../../apps/engine/src/llm/mock-provider.ts";
import { testEnv } from "../../apps/engine/src/test-helpers/determinism/env.ts";
import { finishHandover, openHandover } from "../../qa/desktop/nightly/vault_handover.mjs";
import { type DeviceBrowser, startDeviceBrowser } from "./_helpers/device-browser.ts";

type Plan = Parameters<ReturnType<typeof getMockProvider>["setConversePlan"]>[1];

const original = { key: testEnv.MASTER_KEY, provider: testEnv.LLM_PROVIDER };
const REASON = "Please sign in. The page shows your last invoice only after that.";
const CARD = '[data-testid="chat-choice"], [data-testid$="-choice"]';
const SIGNED_IN = "Invoice 4711: 23.90 EUR";

let shop: ReturnType<typeof Bun.serve>;
let origin = "";
let browser: Browser;
let cockpit: BrowserContext;
let device: DeviceBrowser;
let headers: Record<string, string>;

const html = (body: string) => ({ headers: { "content-type": "text/html" }, body });

function shopPage(request: Request): Response {
  const { pathname } = new URL(request.url);
  if (pathname === "/sign-in")
    return new Response(null, {
      status: 303,
      headers: { location: "/orders", "set-cookie": "sid=1; Path=/; HttpOnly" },
    });
  const signedIn = (request.headers.get("cookie") ?? "").includes("sid=1");
  const page =
    pathname === "/offers"
      ? html(
          `<title>Offers</title><a href="/sign-in">Hello, sign in</a><ul>${Array.from(
            { length: 40 },
            (_, i) => `<li>Offer ${i + 1}: ${60 - i}.90 EUR</li>`,
          ).join("")}</ul>`,
        )
      : signedIn
        ? html(`<title>Orders</title><h1>Your orders</h1><p>${SIGNED_IN}</p>`)
        : html(
            `<title>Sign in</title><a href="/sign-in" style="position:fixed;inset:0;font-size:60px">Sign in now</a>`,
          );
  return new Response(page.body, { headers: page.headers });
}

beforeAll(async () => {
  testEnv.MASTER_KEY = original.key ?? "a".repeat(64);
  testEnv.LLM_PROVIDER = "mock";
  await setUpDeviceRunner("browser_handover_e2e");
  shop = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: shopPage });
  origin = `http://127.0.0.1:${shop.port}`;
  const runner = await enroll("MacBook (Anna)");
  await harness.server.db.insert(deviceAllowances).values({
    tenant_id: harness.server.tenantId,
    device_runner_id: runner.device_id,
    kind: "site",
    item_id: "shop",
    display: origin,
    private: true,
    digest: "a".repeat(64),
    entered_by: "person",
  });
  headers = {
    ...(await browserSessionHeaders(harness.server, harness.server.userId)),
    "x-subkit-client": "cockpit",
  };
  const endpoint = process.env.SUBKIT_TEST_BROWSER_WS;
  browser = endpoint
    ? await chromium.connect(endpoint, { exposeNetwork: "<loopback>" })
    : await chromium.launch();
  device = await startDeviceBrowser(browser, runner, harness.server.baseUrl);
  cockpit = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "en-US" });
  cockpit.setDefaultTimeout(20_000);
  const [name = "", ...value] = (headers.cookie ?? "").split(";")[0]?.split("=") ?? [];
  await cockpit.addCookies([{ name, value: value.join("="), url: harness.server.baseUrl }]);
}, 120_000);

afterAll(async () => {
  try {
    await device?.stop();
  } finally {
    await browser?.close();
    shop?.stop(true);
    await tearDownDeviceRunner();
    if (original.key === undefined) delete testEnv.MASTER_KEY;
    if (original.provider === undefined) delete testEnv.LLM_PROVIDER;
    else testEnv.LLM_PROVIDER = original.provider;
  }
}, 60_000);

beforeEach(() => resetMockProvider());

async function chat(plan: Plan): Promise<string> {
  const { conversation } = await createConversation(
    { tenant_id: harness.server.tenantId, actor_id: harness.server.userId },
    harness.server.db,
  );
  getMockProvider().setConversePlan(conversation.id, plan);
  return conversation.id;
}

async function say(page: Page, id: string, text: string): Promise<void> {
  await page.goto(`${harness.server.baseUrl}/cockpit/chat/${id}`);
  const composer = page.getByTestId("chat-composer-input");
  await composer.fill(text);
  await composer.press("Enter");
}

async function toolOutput(id: string, tool: string): Promise<string> {
  const response = await fetch(`${harness.server.baseUrl}/v1/conversations/${id}`, { headers });
  const { tool_calls } = (await response.json()) as {
    tool_calls: { tool: string; output: unknown }[];
  };
  return JSON.stringify(tool_calls.findLast((entry) => entry.tool === tool)?.output);
}

async function waitingCard(page: Page, after: Plan): Promise<{ id: string; card: string }> {
  const id = await chat([
    { tool: "browser_open", args: { url: `${origin}/orders` } },
    { tool: "browser_handover", args: { reason: REASON } },
    ...after,
  ]);
  await say(page, id, `Show me my last invoice on ${origin}/orders`);
  const card = page.locator(CARD);
  await card.waitFor();
  expect(await card.textContent()).toContain(REASON);
  return { id, card: (await card.getAttribute("data-testid")) ?? "" };
}

const image = (page: Page) => page.locator('[data-testid="chat-takeover"] img').first();

test("skipping the step goes on without a sign-in", async () => {
  const page = await cockpit.newPage();
  const { id, card } = await waitingCard(page, [
    { text: "Without a sign-in I cannot see the invoice." },
  ]);
  await page.getByTestId(`${card}-without`).click();
  await page.getByText("Without a sign-in I cannot see the invoice.").waitFor();
  expect(await toolOutput(id, "browser_handover")).toContain("continue_without");
  expect(await page.locator(CARD).count()).toBe(0);
  await page.close();
}, 60_000);

test("the German card stops the step, and only that reads as stopped", async () => {
  const german = await browser.newContext({ locale: "de-DE" });
  await german.addCookies(await cockpit.cookies());
  const page = await german.newPage();
  const { id, card } = await waitingCard(page, [{ text: "I stopped here." }]);
  const labels = await page.locator(CARD).textContent();
  for (const label of Object.values(HANDOVER_LABELS)) expect(labels).toContain(label.de);
  await page.getByTestId(`${card}-stop`).click();
  await page.getByText("I stopped here.").waitFor();
  expect(await toolOutput(id, "browser_handover")).toContain("device_stopped");
  await german.close();
}, 60_000);

test("a chat message answers the card and the work goes on with it", async () => {
  const page = await cockpit.newPage();
  const { id } = await waitingCard(page, [{ text: "Then I look for the invoice in the mail." }]);
  const composer = page.getByTestId("chat-composer-input");
  await composer.fill("Look in my mail instead");
  await composer.press("Enter");
  await page.getByText("Then I look for the invoice in the mail.").waitFor();
  expect(await toolOutput(id, "browser_handover")).toContain("answered");
  await page.close();
}, 60_000);

test("a public search reads on and ends without a card", async () => {
  const page = await cockpit.newPage();
  const id = await chat([
    { tool: "browser_open", args: { url: `${origin}/offers` } },
    { text: "Offer 40 is the cheapest at 21.90 EUR." },
  ]);
  await say(page, id, `Find the cheapest offer on ${origin}/offers, only search`);
  await page.getByText("Offer 40 is the cheapest at 21.90 EUR.").waitFor();
  expect(await toolOutput(id, "browser_open")).toContain("Offer 40: 21.90 EUR");
  expect(await page.locator(CARD).count()).toBe(0);
  await page.close();
}, 60_000);

test("the person signs in on the card's page while another chat works, and stays signed in", async () => {
  const page = await cockpit.newPage();
  const { id, card } = await waitingCard(page, [
    { tool: "browser_snapshot", args: {} },
    { text: "Your last invoice is no. 4711." },
  ]);

  await openHandover(page);
  await page.getByTestId(`${card}-close`).click();
  await image(page).waitFor({ state: "detached" });
  expect(await page.locator(CARD).isVisible()).toBe(true);

  const other = await cockpit.newPage();
  const second = await chat([
    { tool: "browser_open", args: { url: `${origin}/offers` } },
    { text: "The second chat is done." },
  ]);
  await say(other, second, `Open ${origin}/offers`);
  await other.getByText("The second chat is done.").waitFor();
  await other.close();

  await page.reload();
  await openHandover(page);
  const before = await image(page).getAttribute("src");
  await page.getByTestId("chat-takeover-page").click();
  await page.waitForFunction(
    (src) =>
      document.querySelector('[data-testid="chat-takeover"] img')?.getAttribute("src") !== src,
    before,
  );
  await finishHandover(page);
  await page.getByText("Your last invoice is no. 4711.").waitFor();
  expect(await toolOutput(id, "browser_handover")).toContain("handed_back");
  expect(await toolOutput(id, "browser_snapshot")).toContain(SIGNED_IN);

  const later = await chat([
    { tool: "browser_open", args: { url: `${origin}/orders` } },
    { text: "Still signed in." },
  ]);
  await say(page, later, `Open ${origin}/orders`);
  await page.getByText("Still signed in.").waitFor();
  expect(await toolOutput(later, "browser_open")).toContain(SIGNED_IN);

  const places = device.seen.map((entry) => entry.place);
  expect(new Set(places.map((place) => place.profile)).size).toBe(1);
  expect(new Set(places.map((place) => place.tab)).size).toBeGreaterThan(3);
  await page.close();
}, 90_000);
