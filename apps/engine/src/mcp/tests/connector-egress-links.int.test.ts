import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { type Browser, chromium } from "playwright";
import { getConfig } from "../../config/loader.ts";
import { externalApprovalPolicies } from "../../db/schema/index.ts";
import { browserSessionHeaders } from "../../http/tests/setup.ts";
import { initializeRuntimeConfig } from "../../runtime-config/index.ts";
import { type McpTestSuite, startMcpTestSuite } from "./setup.ts";

let suite: McpTestSuite;
let browser: Browser;
beforeAll(async () => {
  suite = await startMcpTestSuite("egress-links");
  await initializeRuntimeConfig(suite.http.db, getConfig());
  browser = await chromium.launch({ headless: true });
}, 120_000);
afterAll(async () => {
  await browser?.close();
  await suite?.cleanup();
}, 120_000);

test("bug #1366: public MCP and API reason URLs open and focus the deciding Rules row verbatim", async () => {
  const connector = await suite.seedConnector({
    slug: "link-proof",
    driver: "http",
    base_url: "https://example.test",
    environment: "prod",
  });
  const client = await suite.connect();
  const headers = await browserSessionHeaders(suite.http, suite.http.userId);
  for (const scope of ["workspace", "action"] as const) {
    if (scope === "action") {
      await suite.http.db.insert(externalApprovalPolicies).values({
        tenant_id: suite.http.tenantId,
        revision: 1,
        rules: [
          { area: "workspace", connector_id: null, operation: null, mode: "allow" },
          {
            class: "egress",
            area: "http",
            connector_id: connector.id,
            operation: "GET https://example.test/mail",
            mode: "ask",
          },
        ],
      });
    }
    const mcp = await client.callTool({
      name: "call_connector",
      arguments: {
        connector_id: connector.id,
        method: "GET",
        path: "/mail",
        response_mode: "full",
      },
    });
    const content = mcp.content as Array<{ text: string }>;
    const mcpReason = JSON.parse(content[0]!.text).reason;
    const response = await fetch(`${suite.http.baseUrl}/v1/connectors/${connector.id}/call`, {
      method: "POST",
      headers: { authorization: `Bearer ${suite.http.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ method: "GET", path: "/mail" }),
    });
    expect(response.status).toBe(409);
    const apiReason = (await response.json()).details.reason;
    for (const reason of [mcpReason, apiReason]) {
      expect(reason.scope).toBe(scope);
      for (const width of [375, 1280]) {
        const context = await browser.newContext({
          viewport: { width, height: 900 },
          extraHTTPHeaders: headers,
        });
        const page = await context.newPage();
        try {
          const navigation = await page.goto(new URL(reason.change_url, suite.http.baseUrl).href);
          expect(navigation?.status()).toBe(200);
          const id = `approval-rule-${encodeURIComponent(reason.rule_id)}`;
          await page.waitForFunction((id) => document.activeElement?.id === id, id);
          expect(await page.locator(`[id="${id}"]`).getAttribute("aria-label")).toBeTruthy();
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
        } finally {
          await context.close();
        }
      }
    }
  }
  await suite.http.db
    .delete(externalApprovalPolicies)
    .where(eq(externalApprovalPolicies.tenant_id, suite.http.tenantId));
}, 120_000);
