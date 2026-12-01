import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { chromium } from "playwright";
import { llmUsage } from "../../apps/engine/src/db/schema/llm.ts";
import {
  beginLogin,
  ctx,
  responseCookie,
  setupBrowserMemberships,
} from "../../apps/engine/src/http/tests/memberships-fixtures.ts";
import { readLlmCostByKey } from "../../apps/engine/src/stats/llm-cost.ts";
import {
  anthropicStreamAnswer,
  stubProviderHttp,
} from "../../apps/engine/src/test-helpers/provider-http.ts";

setupBrowserMemberships();

test("an existing registration client can configure a public gateway and reopen it in settings", async () => {
  const login = await beginLogin("hosted-gateway-browser", true, { name: "Example owner" });
  const redirect = await login.adapter.finishLogin?.(new Request(login.callback));
  const cookie = redirect && responseCookie(redirect, "subkit_identity_registration");
  if (!cookie) throw new Error("Missing registration cookie");
  const endpoint = process.env.SUBKIT_TEST_BROWSER_WS;
  const browser = endpoint
    ? await chromium.connect(endpoint, { exposeNetwork: "<loopback>" })
    : await chromium.launch();
  const provider = stubProviderHttp(async (call, request) => {
    expect(call.headers["x-api-key"]).toBe("fixture-gateway-key");
    if (request.method === "GET" && new URL(request.url).pathname.endsWith("/models"))
      return Response.json({
        data: [{ id: "fixture-gateway-model" }, { id: "fixture-small-model" }],
      });
    const body = await request.json();
    expect(body.model).toBe("fixture-gateway-model");
    return anthropicStreamAnswer(body.model, "Gateway answered.");
  });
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
    const completeLegacyRegistration = (model: string | null) =>
      page.evaluate(async (model) => {
        const { csrf_token } = await (await fetch("/v1/identity/onboarding")).json();
        const response = await fetch("/v1/identity/onboarding", {
          method: "POST",
          headers: { "content-type": "application/json", "x-subkit-onboarding-csrf": csrf_token },
          body: JSON.stringify({
            display_name: "Example owner",
            workspace_name: "Example workspace",
            timezone: "UTC",
            llm_provider: "anthropic_compatible",
            llm_preset: "other-anthropic",
            llm_api_key: "fixture-gateway-key",
            llm_base_url: "https://api.anthropic.com/v1",
            ...(model ? { llm_model: model } : {}),
          }),
        });
        return { status: response.status, body: await response.json() };
      }, model);
    const choose = await completeLegacyRegistration(null);
    expect(choose.status).toBe(422);
    expect(choose.body.details.models).toContain("fixture-gateway-model");
    expect((await completeLegacyRegistration("fixture-gateway-model")).status).toBe(200);
    expect(provider.calls.map((call) => new URL(call.url).pathname)).toEqual([
      "/v1/models",
      "/v1/messages",
    ]);
    expect(provider.calls[0]?.headers["x-api-key"]).toBe("fixture-gateway-key");
    const usage = await ctx.db
      .select({
        tenantId: llmUsage.tenant_id,
        flow: llmUsage.flow,
        model: llmUsage.model,
        total: llmUsage.total_tokens,
      })
      .from(llmUsage)
      .where(eq(llmUsage.model, "fixture-gateway-model"));
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      flow: "capability_test",
      model: "fixture-gateway-model",
      total: 8,
    });
    const byFlow = await readLlmCostByKey(
      ctx.db,
      {
        tenantId: usage[0]!.tenantId,
        bucket: "year",
        tz: "UTC",
        from: new Date("2000-01-01T00:00:00.000Z"),
        to: new Date("2100-01-01T00:00:00.000Z"),
      },
      ["flow"],
    );
    expect(byFlow.groups.get("flow=capability_test")).toMatchObject({
      unpriced_calls: 1,
      unpriced_models: ["fixture-gateway-model"],
    });

    await page.goto(`${ctx.baseUrl}/cockpit/settings?area=ai`);
    const current = page.getByTestId("settings-workspace-ai-current");
    await current.waitFor();
    expect(await current.textContent()).toContain(
      "Other (Anthropic-compatible) · fixture-gateway-model",
    );
    await page.getByTestId("settings-workspace-ai-edit").click();
    await page.getByTestId("settings-ai-role-routes").waitFor();
  } finally {
    provider.restore();
    await browser.close();
  }
}, 60_000);
