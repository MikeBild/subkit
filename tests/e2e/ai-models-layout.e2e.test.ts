import { expect, test } from "bun:test";
import { chromium, type Page } from "playwright";
import {
  ctx,
  login,
  setupBrowserMemberships,
} from "../../apps/engine/src/http/tests/memberships-fixtures.ts";

setupBrowserMemberships();

const PROVIDER = "33333333-3333-4333-8333-333333333333";
const SECOND = "44444444-4444-4444-8444-444444444444";
const MODEL = "anthropic.claude-sonnet-with-a-very-long-model-identifier-20270101-v1:0";

const connection = (id: string, name: string) => ({
  id,
  name,
  label: name,
  kind: "ollama",
  has_key: true,
  status: "ok",
});
const connections = [
  connection(PROVIDER, "Company-wide-language-model-gateway-for-all-departments"),
  connection(SECOND, "Second provider"),
];
const model = {
  connection_id: PROVIDER,
  model: MODEL,
  name: MODEL,
  recommended: true,
  economical: true,
  capable: true,
  price: { input: 3, output: 15, currency: "USD" },
  typical_reply_cost: null,
};
const selection = {
  primary: { connection_id: PROVIDER, model: MODEL },
  fallback: null,
  role_overrides: [],
};

const overflowing = (page: Page) =>
  page.getByTestId("ai-setup").evaluate((root) => {
    const column = root.parentElement as HTMLElement;
    const limit = column.getBoundingClientRect().right + 0.5;
    const clipped = (element: HTMLElement) => {
      for (let box = element.parentElement; box && box !== root; box = box.parentElement)
        if (getComputedStyle(box).textOverflow === "ellipsis") return true;
      return false;
    };
    const outside = [...root.querySelectorAll<HTMLElement>("*")]
      .filter((element) => {
        if (clipped(element)) return false;
        const box = element.getBoundingClientRect();
        return box.width > 1 && box.height > 1 && box.right > limit;
      })
      .map((element) => element.dataset.testid ?? `${element.tagName}.${element.className}`);
    return { outside: outside.slice(0, 5), page: document.documentElement.scrollWidth };
  });

test("bug #1825: AI & models fits a phone screen in German and English", async () => {
  const session = await login("ai-models-layout-owner");
  const endpoint = process.env.SUBKIT_TEST_BROWSER_WS;
  const browser = endpoint
    ? await chromium.connect(endpoint, { exposeNetwork: "<loopback>" })
    : await chromium.launch();
  try {
    for (const language of ["de-DE", "en-US"]) {
      const context = await browser.newContext({ locale: language });
      await context.addCookies([
        {
          name: "subkit_session",
          value: session.cookie.slice(session.cookie.indexOf("=") + 1),
          url: ctx.baseUrl,
          httpOnly: true,
        },
      ]);
      const page = await context.newPage();
      await page.route("**/v1/settings/ai/setup*", (route) =>
        route.fulfill({
          json: { connections, models: [model], selection, budget: null, next_step: "ready" },
        }),
      );
      await page.route("**/v1/settings/ai/connections*", (route) =>
        route.fulfill({ json: { items: connections } }),
      );
      await page.setViewportSize({ width: 375, height: 900 });
      await page.goto(`${ctx.baseUrl}/cockpit/settings?area=ai`);
      await page.getByTestId(`ai-setup-provider-${PROVIDER}`).waitFor();
      await page.getByTestId("ai-setup-advanced-toggle").click();
      await page.getByTestId("settings-ai-role-routes").waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const width of [320, 375, 414, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const { outside, page: pageWidth } = await overflowing(page);
        expect(outside, `${language} at ${width}px`).toEqual([]);
        expect(pageWidth, `${language} at ${width}px`).toBeLessThanOrEqual(width);
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
}, 90_000);
