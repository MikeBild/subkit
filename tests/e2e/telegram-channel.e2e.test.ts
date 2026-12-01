import { afterAll, beforeAll, expect, test } from "bun:test";
import { chromium } from "playwright";
import { settingsPersonalDe as copy } from "../../apps/cockpit/src/lib/i18n/settings-personal.ts";
import {
  browserSessionHeaders,
  createHttpTestServer,
} from "../../apps/engine/src/http/tests/setup.ts";

let ctx: Awaited<ReturnType<typeof createHttpTestServer>>;
beforeAll(async () => {
  ctx = await createHttpTestServer("telegram-cockpit");
});
afterAll(async () => {
  await ctx?.cleanup();
});

test("connects, pairs and disconnects a bot through the authenticated Cockpit", async () => {
  const endpoint = process.env.SUBKIT_TEST_BROWSER_WS;
  const browser = endpoint
    ? await chromium.connect(endpoint, { exposeNetwork: "<loopback>" })
    : await chromium.launch();
  const original = globalThis.fetch;
  const token = "12345:cockpit_test";
  const upstream: typeof fetch = Object.assign(
    async (...args: Parameters<typeof fetch>) => {
      if (String(args[0]) === `https://api.telegram.org/bot${token}/getMe`) {
        return Response.json({ ok: true, result: { id: 12345, username: "subkit_test_bot" } });
      }
      return original(...args);
    },
    { preconnect: original.preconnect },
  );
  try {
    globalThis.fetch = upstream;
    const context = await browser.newContext();
    const headers = await browserSessionHeaders(ctx, ctx.userId);
    const [cookie] = (headers.cookie ?? "").split(";");
    const split = cookie!.indexOf("=");
    await context.addCookies([
      {
        name: cookie!.slice(0, split),
        value: cookie!.slice(split + 1),
        url: ctx.baseUrl,
        httpOnly: true,
      },
    ]);
    await context.addInitScript(() => localStorage.setItem("sk-cockpit-locale", "de"));
    const page = await context.newPage();
    await page.goto(`${ctx.baseUrl}/cockpit/settings/telegram`, { waitUntil: "domcontentloaded" });
    expect(await page.getByTestId("setup-skip").count()).toBe(0);
    await page.getByText(copy["settings.telegram.empty"], { exact: true }).waitFor();
    await page.getByRole("button", { name: copy["settings.telegram.connect"] }).click();
    await page.getByLabel(copy["settings.telegram.token"]).fill(token);
    await page
      .locator("form")
      .getByRole("button", { name: copy["settings.telegram.connect"] })
      .click();
    await page
      .getByText(copy["settings.telegram.connected"].replace("{name}", "subkit_test_bot"), {
        exact: true,
      })
      .waitFor();
    expect(await page.getByLabel(copy["settings.telegram.token"]).count()).toBe(0);
    await page.getByRole("button", { name: copy["settings.telegram.pair"] }).click();
    const link = page.getByRole("link", { name: copy["settings.telegram.follow"] });
    await link.waitFor();
    expect(await link.getAttribute("href")).toMatch(
      /^https:\/\/t\.me\/subkit_test_bot\?start=[A-Za-z0-9_-]{32}$/,
    );
    await page.getByRole("button", { name: copy["settings.telegram.disconnect"] }).click();
    await page
      .getByRole("group", { name: copy["settings.telegram.confirm"] })
      .getByRole("button", { name: copy["settings.telegram.disconnect"] })
      .click();
    await page.getByText(copy["settings.telegram.empty"], { exact: true }).waitFor();
    expect(await link.count()).toBe(0);
  } finally {
    globalThis.fetch = original;
    await browser.close();
  }
}, 120_000);
