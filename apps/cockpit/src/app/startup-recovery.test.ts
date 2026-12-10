import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { type Browser, chromium } from "playwright";
import { cockpitCsp, inlineScriptHashes } from "../../../engine/src/http/cockpit";

// Exercise the real document under the production CSP. The module fixture isolates
// startup transport from authentication and backend state, including a failed import.
const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
});
afterAll(async () => browser?.close());

for (const failedPath of ["/src/main.tsx", "/dependency.js"]) {
  test(`bug #1330: blocked ${failedPath} leaves a retry state and recovers after 60 seconds`, async () => {
    const context = await browser.newContext({
      viewport: { width: failedPath === "/dependency.js" ? 375 : 1280, height: 800 },
    });
    const page = await context.newPage();
    const responses: number[] = [];
    let blocked = true;
    let documents = 0;
    await page.clock.install();
    await page.route("http://startup.test/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/cockpit/") {
        documents++;
        await route.fulfill({
          body: html,
          contentType: "text/html",
          headers: {
            "Content-Security-Policy": cockpitCsp(inlineScriptHashes(html)),
          },
        });
      } else if (path === failedPath && blocked) {
        await route.fulfill({
          status: 429,
          headers: { "Retry-After": "60" },
          body: "Too many requests",
        });
      } else {
        await route.fulfill({
          contentType: "text/javascript",
          body:
            path === "/src/main.tsx"
              ? 'import "/dependency.js"; document.getElementById("root").innerHTML = "<main><h1>Cockpit ready</h1></main>";'
              : "export {};",
        });
      }
    });
    page.on("response", (response) => responses.push(response.status()));
    try {
      await page.goto("http://startup.test/cockpit/");
      const retry = page.getByRole("button", { name: "Retry loading" });
      await retry.waitFor({ timeout: 2000 });
      expect(await page.locator("#root").textContent()).toContain("60");
      expect(await retry.isDisabled()).toBe(true);
      const requestsBeforeWait = responses.length;
      await page.clock.runFor(59_000);
      expect(await retry.isDisabled()).toBe(true);
      expect(documents).toBe(1);
      expect(responses.length).toBe(requestsBeforeWait);
      await page.clock.runFor(1_000);
      expect(await retry.isEnabled()).toBe(true);
      blocked = false;
      await retry.click();
      await page.getByRole("heading", { name: "Cockpit ready" }).waitFor();
      expect(await retry.count()).toBe(0);
      expect(documents).toBe(2);
      // Recovery must not erase the original failed response from the receipt.
      expect(responses).toContain(429);
    } finally {
      await context.close();
    }
  });
}

test("a successful first load replaces the startup controls without a retry", async () => {
  const page = await browser.newPage();
  try {
    await page.route("http://startup.test/**", async (route) => {
      await route.fulfill(
        new URL(route.request().url()).pathname === "/cockpit/"
          ? {
              body: html,
              contentType: "text/html",
              headers: { "Content-Security-Policy": cockpitCsp(inlineScriptHashes(html)) },
            }
          : {
              contentType: "text/javascript",
              body: 'document.getElementById("root").innerHTML = "<main><h1>Cockpit ready</h1></main>";',
            },
      );
    });
    await page.goto("http://startup.test/cockpit/");
    await page.getByRole("heading", { name: "Cockpit ready" }).waitFor();
    expect(await page.getByRole("button", { name: "Retry loading" }).count()).toBe(0);
  } finally {
    await page.close();
  }
});
