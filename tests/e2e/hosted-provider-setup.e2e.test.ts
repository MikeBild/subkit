import { expect, test } from "bun:test";
import { chromium } from "playwright";
import {
  beginLogin,
  ctx,
  responseCookie,
  setupBrowserMemberships,
} from "../../apps/engine/src/http/tests/memberships-fixtures.ts";
import { stubWorkspaceAi } from "../../apps/engine/src/test-helpers/provider-http.ts";

setupBrowserMemberships();

test("a hosted owner chooses a provider, corrects a rejected key and enters the workspace", async () => {
  const login = await beginLogin("hosted-provider-browser", true, { name: "Example owner" });
  const redirect = await login.adapter.finishLogin?.(new Request(login.callback));
  const cookie = redirect && responseCookie(redirect, "subkit_identity_registration");
  if (!cookie) throw new Error("Missing registration cookie");
  const endpoint = process.env.SUBKIT_TEST_BROWSER_WS;
  const browser = endpoint
    ? await chromium.connect(endpoint, { exposeNetwork: "<loopback>" })
    : await chromium.launch();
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
    await page.getByRole("button", { name: "Anthropic", exact: true }).click();
    expect(await page.locator('input[name="model"]:visible').count()).toBe(0);
    const key = page.locator('input[name="apiKey"]');
    const submit = async () => {
      const result = page.waitForResponse(
        (r) => r.url().endsWith("/v1/identity/onboarding") && r.request().method() === "POST",
      );
      await page.locator('form button[type="submit"]').click();
      return result;
    };
    await key.fill("incorrect-key");
    expect((await submit()).status()).toBe(422);
    await page.getByRole("alert").first().waitFor();
    expect(await key.inputValue()).toBe("incorrect-key");
    await key.fill("fixture-key");
    expect((await submit()).status()).toBe(200);
    await page.waitForURL((url) => !url.pathname.endsWith("/welcome"));
    expect(await key.count()).toBe(0);
    expect(provider.calls.map((call) => call.headers["x-api-key"])).toEqual([
      "incorrect-key",
      "fixture-key",
    ]);
  } finally {
    provider.restore();
    await browser.close();
  }
}, 60_000);
