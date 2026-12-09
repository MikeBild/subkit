import "../../apps/cockpit/src/features/audit/ui/calm-timeline.test-support";
import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

test("AuditTimelinePage exposes technical disclosure directly, retaining other details and permissions", async () => {
  const server = await createServer({
    configFile: fileURLToPath(new URL("../../apps/cockpit/vite.config.ts", import.meta.url)),
    base: "/",
    server: { port: 0 },
    logLevel: "error",
    plugins: [
      {
        name: "audit-page-fixture",
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            if (!req.url?.startsWith("/audit-fixture")) return next();
            const html = await server.transformIndexHtml(
              req.url,
              '<html><body><div id="root"></div><script type="module">import "/src/index.css"; import { mountTimeline } from "/src/features/audit/ui/calm-timeline.test-support.tsx"; mountTimeline();</script></body></html>',
            );
            res.setHeader("Content-Type", "text/html");
            res.end(html);
          });
        },
      },
    ],
  });
  await server.listen();
  const address = server.httpServer!.address();
  if (!address || typeof address === "string") throw new Error("Missing fixture port");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("requestfailed", (request) => errors.push(request.url()));
    page.on("response", (response) => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    for (const { locale, kind, reason } of ["de", "en"].flatMap((locale) =>
      ["change", "error"].flatMap((kind) =>
        (kind === "error"
          ? ["raw_engine_failure_42", "HTTP 418", "Please try again"]
          : ["Updated handling"]
        ).map((reason) => ({ locale, kind, reason })),
      ),
    )) {
      for (const width of [375, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(
          `http://localhost:${address.port}/audit-fixture?locale=${locale}&kind=${kind}&reason=${encodeURIComponent(reason)}`,
        );
        const event = page.getByTestId("audit-timeline-entry-open").first();
        await event.waitFor();
        await event.focus();
        await page.keyboard.press("Enter");
        const detail = page.getByTestId("audit-entry-details");
        const toggle = detail.getByRole("button", {
          name: locale === "de" ? "Technisch" : "Technical",
          exact: true,
        });
        await toggle.waitFor({ timeout: 5000 });
        expect(await toggle.getAttribute("aria-expanded")).toBe("false");
        expect(await detail.ariaSnapshot()).not.toContain("trace-private-fixture");
        expect(await detail.ariaSnapshot()).not.toContain("raw_engine_failure_42");
        expect(await detail.getByText("trace-private-fixture").count()).toBe(0);
        await toggle.focus();
        expect(
          await toggle.evaluate(
            (node) => node === document.activeElement && node.matches(":focus-visible"),
          ),
        ).toBe(true);
        await page.keyboard.press("Enter");
        expect(await toggle.getAttribute("aria-expanded")).toBe("true");
        expect(await detail.ariaSnapshot()).toContain("trace-private-fixture");
        if (kind === "error") expect(await detail.ariaSnapshot()).toContain(reason);
        await page.keyboard.press("Space");
        expect(await toggle.getAttribute("aria-expanded")).toBe("false");
        expect(await detail.ariaSnapshot()).not.toContain("trace-private-fixture");
        expect(await detail.ariaSnapshot()).not.toContain("raw_engine_failure_42");
        const summary = detail.locator("summary");
        expect(await summary.count()).toBe(1);
        await summary.focus();
        await page.keyboard.press("Enter");
        expect(await detail.getByTestId("audit-detail-facts").isVisible()).toBe(true);
        if (kind === "error" && reason !== "Please try again") {
          expect(await detail.ariaSnapshot()).not.toContain(reason);
          expect(await detail.getByText(reason, { exact: true }).count()).toBe(0);
        }
        if (reason === "Please try again") expect(await detail.ariaSnapshot()).toContain(reason);

        expect(
          await detail
            .getByRole("button", { name: locale === "de" ? "Technisch" : "Technical", exact: true })
            .count(),
        ).toBe(1);
        if (kind === "change")
          expect(await detail.getByText("Updated handling").count()).toBeGreaterThan(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        const journey = readFileSync(
          new URL("../../qa/exploratory/audit-incident/journey.mjs", import.meta.url),
          "utf8",
        );
        const block = journey.slice(
          journey.indexOf("  const openedEvent="),
          journey.indexOf("  await page.getByText('Synthetic dispatch operator'"),
        );
        const execute = new Function(
          "page",
          "assert",
          "runId",
          "return (async () => {" + block + "})();",
        );
        if (
          width === 1440 &&
          process.env.SOFAKIT_WORK &&
          (kind === "change" || reason === "HTTP 418")
        )
          await page.screenshot({
            path: `${process.env.SOFAKIT_WORK}/evidence/timeline-${locale}-${kind}.jpg`,
            type: "jpeg",
            quality: 70,
          });
        if (width >= 1280) await execute(page, assert, "execution-private-fixture");
      }
      await page.goto(
        `http://localhost:${address.port}/audit-fixture?locale=${locale}&forbidden=1`,
      );
      await page.getByTestId("resource-permission-alert").waitFor();
      expect(await page.getByTestId("audit-timeline-entry-open").count()).toBe(0);
      expect(await page.getByText("trace-private-fixture").count()).toBe(0);
    }
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    await server.close();
  }
}, 120_000);
