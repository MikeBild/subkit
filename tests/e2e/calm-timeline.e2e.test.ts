import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";
import { timelineEntry } from "../../apps/cockpit/src/features/audit/ui/calm-timeline.test-support";
import { translate } from "../../apps/cockpit/src/lib/i18n";

test.each(["de", "en"] as const)(
  "AuditTimelinePage %s exposes technical disclosure directly, retaining other details and permissions",
  async (fixtureLocale) => {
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
      for (const { locale, kind, reason } of [fixtureLocale].flatMap((locale) =>
        ["change", "error"].flatMap((kind) =>
          (kind === "error"
            ? ["raw_engine_failure_42", "HTTP 418", "Please try again"]
            : ["Updated handling", "populated", "long"]
          ).map((reason) => ({ locale, kind, reason })),
        ),
      )) {
        for (const width of [375, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.goto(
            `http://localhost:${address.port}/audit-fixture?locale=${locale}&kind=${kind}&reason=${encodeURIComponent(reason)}${reason === "populated" ? "&populated=1" : reason === "long" ? "&populated=1&long=1" : ""}`,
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
          expect(await detail.ariaSnapshot()).not.toContain("workflow_approvals");
          await toggle.focus();
          expect(
            await toggle.evaluate(
              (node) => node === document.activeElement && node.matches(":focus-visible"),
            ),
          ).toBe(true);
          await page.keyboard.press("Enter");
          expect(await toggle.getAttribute("aria-expanded")).toBe("true");
          expect(await detail.ariaSnapshot()).toContain("trace-private-fixture");
          if (reason === "populated")
            expect(await detail.ariaSnapshot()).toContain("workflow_approvals");
          if (reason === "populated" || reason === "long") {
            for (const dark of [false, true]) {
              await page.evaluate(
                (dark) => document.documentElement.classList.toggle("dark", dark),
                dark,
              );
              const value = detail.getByText(
                reason === "long"
                  ? "execution-private-" + "0123456789abcdef".repeat(10)
                  : "execution-private-fixture",
                { exact: true },
              );
              await value.scrollIntoViewIfNeeded();
              const metrics = await value.evaluate((node) => {
                const range = document.createRange();
                range.selectNodeContents(node);
                return {
                  width: node.getBoundingClientRect().width,
                  height: range.getBoundingClientRect().height,
                  font: getComputedStyle(node).fontSize,
                  line: getComputedStyle(node).lineHeight,
                  wrap: getComputedStyle(node).whiteSpace,
                };
              });
              expect(metrics.width).toBeGreaterThan(100);
              expect(metrics.height).toBeLessThan(reason === "long" ? 200 : 72);
              expect(metrics.font).toBe("12px");
              expect(metrics.line).toBe("18px");
              expect(metrics.wrap).toBe("pre-wrap");
              if (process.env.SOFAKIT_WORK && width !== 1280 && reason === "long")
                await page.screenshot({
                  path: `${process.env.SOFAKIT_WORK}/evidence/readable-${locale}-${width}-${dark}.jpg`,
                  type: "jpeg",
                  quality: 70,
                });
            }
            await toggle.focus();
          }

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
          expect(await detail.ariaSnapshot()).not.toContain("workflow_approvals");
          expect(
            await detail.locator("code:visible, .font-mono:visible").allTextContents(),
          ).toEqual([]);
          if (reason === "populated") {
            const ordinary = detail.getByTestId("audit-change-summary");
            expect(
              await detail
                .locator('[data-kind="change"] .rounded-full.border')
                .evaluateAll((chips) =>
                  chips.every(
                    (chip) =>
                      chip.getBoundingClientRect().right <= document.documentElement.clientWidth,
                  ),
                ),
            ).toBe(true);
            expect(await ordinary.ariaSnapshot()).toContain(
              translate(locale === "de" ? "de" : "en", "approvalPolicy.label"),
            );
            expect(await ordinary.ariaSnapshot()).toContain("pair");
            expect(await ordinary.ariaSnapshot()).toContain("single");
          }
          if (reason === "Please try again") expect(await detail.ariaSnapshot()).toContain(reason);

          expect(
            await detail
              .getByRole("button", {
                name: locale === "de" ? "Technisch" : "Technical",
                exact: true,
              })
              .count(),
          ).toBe(1);
          if (kind === "change")
            expect(await detail.getByText("Updated handling").count()).toBeGreaterThan(0);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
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
              path: `${process.env.SOFAKIT_WORK}/evidence/timeline-${locale}-${kind}${reason === "populated" ? "-changes" : ""}.jpg`,
              type: "jpeg",
              quality: 70,
            });
          if (width >= 1280)
            await execute(
              page,
              assert,
              reason === "long"
                ? "execution-private-" + "0123456789abcdef".repeat(10)
                : "execution-private-fixture",
            );
        }
        await page.goto(
          `http://localhost:${address.port}/audit-fixture?locale=${locale}&forbidden=1`,
        );
        await page.getByTestId("resource-permission-alert").waitFor();
        expect(await page.getByTestId("audit-timeline-entry-open").count()).toBe(0);
        expect(await page.getByText("trace-private-fixture").count()).toBe(0);
      }
      for (const locale of [fixtureLocale]) {
        const entry = timelineEntry(new URLSearchParams({ locale }));
        let release!: () => void;
        let requested!: () => void;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const request = new Promise<void>((resolve) => {
          requested = resolve;
        });
        await page.route("**/v1/audit-log**", async (route) => {
          requested();
          await gate;
          await route.fulfill({
            json: new URL(route.request().url()).pathname.endsWith("/audit-log")
              ? { items: [entry, { ...entry, id: "second-event" }], next_cursor: null }
              : entry,
          });
        });
        await page.goto(
          `http://localhost:${address.port}/audit-fixture?locale=${locale}&delayed=1&entry=${entry.id}`,
        );
        await request;
        expect(await page.getByTestId("audit-entry-details").count()).toBe(0);
        const journey = readFileSync(
          new URL("../../qa/exploratory/audit-incident/journey.mjs", import.meta.url),
          "utf8",
        );
        const block = journey.slice(
          journey.indexOf("  const openedEvent="),
          journey.indexOf("  await page.getByText('Synthetic dispatch operator'"),
        );
        const running = new Function(
          "page",
          "assert",
          "runId",
          "return (async () => {" + block + "})();",
        )(page, assert, entry.execution_id);
        const outcome = Promise.resolve(running).then(
          () => null,
          (error) => error,
        );
        await page.evaluate(() => new Promise(requestAnimationFrame));
        release();
        expect(await outcome).toBeNull();
        const setup = readFileSync(
          new URL("../../qa/exploratory/setup-pair-policy/journey.mjs", import.meta.url),
          "utf8",
        );
        const setupBlock = setup.slice(
          setup.indexOf("    const selectedEvent="),
          setup.indexOf("  } catch(error){", setup.indexOf("    const selectedEvent=")),
        );
        const evidence = mkdtempSync(join(tmpdir(), "audit-journey-"));
        const report = { observed: {} };
        try {
          await new Function(
            "page",
            "assert",
            "evidence",
            "report",
            "return (async () => {" + setupBlock + "})();",
          )(page, assert, evidence, report);
          expect(statSync(join(evidence, "audit-policy-event.png")).size).toBeGreaterThan(0);
          expect(report.observed).toHaveProperty("auditScreenshot.rows", 2);
        } finally {
          rmSync(evidence, { recursive: true, force: true });
        }
        await page.unroute("**/v1/audit-log**");
      }
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
      await server.close();
    }
  },
  120_000,
);
