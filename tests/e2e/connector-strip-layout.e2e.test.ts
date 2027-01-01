import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { chromium, type Page } from "playwright";
import { translate } from "../../apps/cockpit/src/lib/i18n";
import { connectors } from "../../apps/engine/src/db/schema/connectors.ts";
import {
  browserHeaders,
  ctx,
  login,
  setupBrowserMemberships,
} from "../../apps/engine/src/http/tests/memberships-fixtures.ts";

setupBrowserMemberships();

const LOCALES = [
  { locale: "de", browser: "de-DE" },
  { locale: "en", browser: "en-US" },
] as const;
const WIDTHS = [320, 375, 414, 639, 640, 1280];

async function createConnector(
  session: Awaited<ReturnType<typeof login>>,
  slug: string,
  baseUrl: string,
) {
  const response = await fetch(`${ctx.baseUrl}/v1/connectors`, {
    method: "POST",
    headers: browserHeaders(session),
    body: JSON.stringify({
      name: slug,
      slug,
      driver: "http",
      base_url: baseUrl,
      auth_type: "oauth2",
      environment: "prod",
    }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

const measure = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((element) => {
    const card = element.closest('[data-slot="status-strip"]');
    if (!card) throw new Error("the action is not in a strip");
    const text = document.createRange();
    text.selectNodeContents(element);
    const edges = ({ left, right, top, bottom }: DOMRect) => ({ left, right, top, bottom });
    return {
      card: edges(card.getBoundingClientRect()),
      button: edges(element.getBoundingClientRect()),
      text: edges(text.getBoundingClientRect()),
      pageWidth: document.documentElement.scrollWidth,
    };
  });

async function expectInsideCard(page: Page, testId: string, label: string) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const at = `${label} at ${width}px`;
    expect(await page.getByTestId(testId).textContent(), at).toBe(label);
    const { card, button, text, pageWidth } = await measure(page, testId);
    expect(card.right, at).toBeLessThanOrEqual(width);
    expect(pageWidth, at).toBeLessThanOrEqual(width);
    for (const [inner, outer] of [
      [button, card],
      [text, button],
    ] as const) {
      expect(inner.left, at).toBeGreaterThanOrEqual(outer.left);
      expect(inner.right, at).toBeLessThanOrEqual(outer.right);
      expect(inner.top, at).toBeGreaterThanOrEqual(outer.top);
      expect(inner.bottom, at).toBeLessThanOrEqual(outer.bottom);
    }
    const height = button.bottom - button.top;
    if (width >= 640) expect(height, at).toBe(40);
    else expect(height, at).toBeGreaterThanOrEqual(40);
  }
}

test("bug #1776: the connector strip keeps every action inside its card on phones", async () => {
  const session = await login("connector-strip-owner");
  const rejected = await createConnector(session, "rejected-client", "https://example.com");
  await ctx.db
    .update(connectors)
    .set({ needs_reauth: true, auth_failed_reason: "oauth2_client_rejected:deleted_client" })
    .where(eq(connectors.id, rejected));
  const local = await createConnector(session, "local-service", "http://localhost:9999");

  const endpoint = process.env.SUBKIT_TEST_BROWSER_WS;
  const browser = endpoint
    ? await chromium.connect(endpoint, { exposeNetwork: "<loopback>" })
    : await chromium.launch();
  try {
    for (const { locale, browser: language } of LOCALES) {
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
      await page.route(`**/v1/connectors/${local}/test`, (route) =>
        route.fulfill({
          json: {
            ok: false,
            latency_ms: 1,
            error_code: "network",
            detail: "Use host.docker.internal instead of localhost",
          },
        }),
      );

      await page.goto(`${ctx.baseUrl}/cockpit/connectors/${rejected}`);
      await page.getByTestId("connector-enter-client").waitFor();
      await page.evaluate(() => document.fonts.ready);
      await expectInsideCard(
        page,
        "connector-enter-client",
        translate(locale, "connectorStrip.action.enterClient"),
      );

      await page.goto(`${ctx.baseUrl}/cockpit/connectors/${local}`);
      await page.getByTestId("connector-test").click();
      await page.getByTestId("connector-use-docker-host").waitFor();
      await expectInsideCard(
        page,
        "connector-use-docker-host",
        translate(locale, "connectorPage.dockerHostRetry"),
      );
      await expectInsideCard(
        page,
        "connector-recheck",
        translate(locale, "connectorStrip.action.recheck"),
      );
      await context.close();
    }
  } finally {
    await browser.close();
  }
}, 90_000);
