import { afterEach, expect, setSystemTime, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { chromium } from "playwright";
import { renderInRouter } from "../../apps/cockpit/src/components/cockpit/patterns/test-utils";
import { item } from "../../apps/cockpit/src/features/overview/model/overview-model-fixtures";
import { formatDate, translate } from "../../apps/cockpit/src/lib/i18n";
import { InboxPage } from "../../apps/cockpit/src/pages/inbox";

const FIXED_NOW = Date.parse("2026-09-28T00:00:00Z");

afterEach(() => setSystemTime());

test("bug #1189: dated retirement details remain fully readable on mobile", async () => {
  setSystemTime(FIXED_NOW);
  const assets = new URL("../../assets/cockpit/", import.meta.url);
  const index = await Bun.file(new URL("index.html", assets)).text();
  const styles = [...index.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)].join("\n");
  const pages = new Map<string, string>();
  for (const locale of ["de", "en"] as const) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    });
    client.setQueryData(["attention"], {
      items: ([10, 31, -1, null, "gone"] as const).map((days) =>
        item({
          id: `connector:days-${days}`,
          kind: "connector",
          class: days === -1 || days === "gone" ? "failing" : "decide",
          severity: days === 31 || days === null ? "notice" : "urgent",
          reason: "needs_update",
          subject: { kind: "connector", id: `days-${days}`, name: `Vendor ${days}` },
          deadline:
            days === null
              ? null
              : new Date(FIXED_NOW + (days === "gone" ? 10 : days) * 86_400_000).toISOString(),
        }),
      ),
      snoozed: [],
      sources: {},
    });
    const markup = await renderInRouter(
      <QueryClientProvider client={client}>
        <InboxPage permissions={["execution:read"]} />
      </QueryClientProvider>,
      locale,
    );
    pages.set(
      `/${locale}`,
      `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body>${markup}</body></html>`,
    );
    client.clear();
  }
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/favicon.ico") return new Response(null, { status: 204 });
      if (pages.has(path))
        return new Response(pages.get(path), { headers: { "content-type": "text/html" } });
      return new Response(Bun.file(new URL(path.replace(/^\/cockpit\//, ""), assets)));
    },
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.clock.setFixedTime(new Date(FIXED_NOW));
    for (const locale of ["de", "en"] as const) {
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${server.url}${locale}`);
        await page.evaluate(() => document.fonts.ready);
        const details = page
          .locator('li[id*="attention:connector:"] span.text-muted-foreground')
          .filter({ hasText: locale === "de" ? "aktualisieren." : "update now." });
        expect(await details.count()).toBe(2);
        for (const days of [10, 31]) {
          expect(await details.allTextContents()).toContain(
            translate(locale, "ibx.retirement.soon", {
              date: formatDate(locale, new Date(FIXED_NOW + days * 86_400_000).toISOString()),
            }),
          );
        }
        for (const [id, key, date] of [
          [-1, "ibx.retirement.past", "2026-09-27T00:00:00Z"],
          [null, "ibx.retirement.undated", null],
        ] as const) {
          const row = page.locator(`li[id$="attention:connector:days-${id}"]`);
          expect(await row.textContent()).toContain(
            translate(locale, key, date ? { date: formatDate(locale, date) } : undefined),
          );
        }
        const gone = page.locator('li[id$="attention:connector:days-gone"]');
        expect(await gone.textContent()).toContain(
          translate(locale, "connectors.healthState.needsUpdate"),
        );
        expect(await gone.textContent()).not.toContain(formatDate(locale, "2026-10-08T00:00:00Z"));
        for (const detail of await details.all()) {
          const box = await detail.evaluate((el) => ({
            width: el.clientWidth,
            content: el.scrollWidth,
          }));
          expect(box.content).toBeLessThanOrEqual(box.width);
        }
      }
    }
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 30_000);
