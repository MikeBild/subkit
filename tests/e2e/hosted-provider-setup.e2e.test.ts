import { expect, test } from "bun:test";
import { chromium } from "playwright";
import {
  beginLogin,
  ctx,
  responseCookie,
  setupBrowserMemberships,
} from "../../apps/engine/src/http/tests/memberships-fixtures.ts";
import { withTestEnv } from "../../apps/engine/src/test-helpers/determinism/env.ts";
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
  const trial = withTestEnv({
    HOSTED_TRIAL_ENABLED: "true",
    HOSTED_TRIAL_LLM_PROVIDER: "anthropic",
    HOSTED_TRIAL_LLM_MODEL: "claude-haiku-4-5",
    HOSTED_TRIAL_LLM_API_KEY: "fixture-key",
    HOSTED_TRIAL_LLM_BASE_URL: "https://api.anthropic.com",
    HOSTED_TRIAL_MAX_INPUT_TOKENS: "180000",
    HOSTED_TRIAL_MAX_OUTPUT_TOKENS: "512",
    HOSTED_TRIAL_INPUT_EUR_PER_MILLION: "1",
    HOSTED_TRIAL_OUTPUT_EUR_PER_MILLION: "8",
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
    await page.getByTestId("chat-composer-input").fill("Summarize my open tickets.");
    expect(await page.getByTestId("setup-skip").count()).toBe(0);
    await page.getByTestId("setup-sample").click();
    await page.getByTestId("setup-sample-result").getByText("DEMO-12").waitFor();
    expect(await page.getByTestId("chat-composer-input").inputValue()).toBe(
      "Summarize my open tickets.",
    );
    expect(provider.calls).toHaveLength(0);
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
    trial.restore();
    provider.restore();
    await browser.close();
  }
}, 60_000);
