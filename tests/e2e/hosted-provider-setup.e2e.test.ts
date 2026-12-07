import { expect, test } from "bun:test";
import { chromium } from "playwright";
import {
  beginLogin,
  ctx,
  responseCookie,
  setupBrowserMemberships,
} from "../../apps/engine/src/http/tests/memberships-fixtures.ts";
import { deleteAiConnection } from "../../apps/engine/src/llm/persistence/connections.ts";
import { seedPilotRoute } from "../../apps/engine/src/test-helpers/pilot-route.ts";
import { stubWorkspaceAi } from "../../apps/engine/src/test-helpers/provider-http.ts";

setupBrowserMemberships();

test("a hosted owner opens the first composer and previews sample data without connecting an AI provider", async () => {
  const login = await beginLogin("hosted-provider-browser", true, { name: "Example owner" });
  const redirect = await login.adapter.finishLogin?.(new Request(login.callback));
  const cookie = redirect && responseCookie(redirect, "subkit_identity_registration");
  if (!cookie) throw new Error("Missing registration cookie");
  const endpoint = process.env.SUBKIT_TEST_BROWSER_WS;
  const browser = endpoint
    ? await chromium.connect(endpoint, { exposeNetwork: "<loopback>" })
    : await chromium.launch();
  const pilot = await seedPilotRoute(ctx.db, ctx.tenantId, {
    kind: "anthropic",
    model: "claude-haiku-4-5",
    api_key: "fixture-key",
  });
  const provider = stubWorkspaceAi("fixture-key", "Model answered.");
  try {
    const page = await browser.newPage({ locale: "de-DE" });
    await page.context().addCookies([
      {
        name: "subkit_identity_registration",
        value: cookie.slice(cookie.indexOf("=") + 1),
        url: ctx.baseUrl,
        httpOnly: true,
      },
    ]);
    await page.goto(`${ctx.baseUrl}/cockpit/welcome`);
    expect(await page.locator('input[name="apiKey"]').count()).toBe(0);
    await page.getByTestId("welcome-submit").click();
    await page.waitForURL("**/cockpit/chat/new");
    await page.getByTestId("chat-composer-input").waitFor();
    await page.goto(`${ctx.baseUrl}/cockpit/chat/new?setup=1&job=tickets`);
    await page.getByTestId("setup-page").waitFor();
    await page.getByTestId("setup-sample").click();
    await page.getByTestId("setup-sample-result").getByText("DEMO-12").waitFor();
    expect(await page.locator('input[name="apiKey"]').count()).toBe(0);
    expect(provider.calls).toHaveLength(0);
    await page.goto(`${ctx.baseUrl}/cockpit/chat/new`);
    await page.getByTestId("chat-composer-input").fill("Summarize my open tickets.");
    await page.getByTestId("chat-composer-submit").click();
    await page.getByText("Model answered.", { exact: true }).first().waitFor();
    expect(new URL(page.url()).pathname).toMatch(/^\/cockpit\/chat\/[a-f\d-]+$/i);
    await page.reload();
    await page.getByText("Model answered.", { exact: true }).first().waitFor();
    await page
      .getByTestId("chat-trial-remaining")
      .getByText(/2 von 3/)
      .waitFor();
    expect(provider.calls.length).toBeGreaterThan(0);
  } finally {
    await deleteAiConnection(
      ctx.db,
      { tenant_id: ctx.tenantId, actor_type: "system", actor_id: null },
      pilot.id,
    );
    provider.restore();
    await browser.close();
  }
}, 60_000);
