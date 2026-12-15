import { expect, test } from "bun:test";
import { i18nValue } from "../../apps/cockpit/src/components/cockpit/patterns/test-utils";
import { ENTRY } from "../../apps/cockpit/src/features/audit/model/audit-entries-fixtures";
import { AuditKindDetail } from "../../apps/cockpit/src/features/audit/ui/audit-kind-detail";
import { I18nContext } from "../../apps/cockpit/src/lib/i18n-context";
import { UiProvider } from "../../packages/ui/src/lib/ui-context";
import { TechDetail } from "../../packages/ui/src/molecules/error-notice";
import { DetailPage } from "../../packages/ui/src/templates/detail-page";
import {
  cockpitCss,
  responsiveTechnicalClasses,
  styledContent,
} from "../../packages/ui/src/test/cockpit-css.test-support";
import { installPaintedText } from "../../packages/ui/src/test/painted-text.test-support";

test("AC-5/9: browser validates localized accessible names and desktop-only monospace escapes", async () => {
  const { chromium } = await import("playwright");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const endpoint = process.env.SUBKIT_TEST_BROWSER_WS;
  const browser = endpoint
    ? await chromium.connect(endpoint, { exposeNetwork: "<loopback>" })
    : await chromium.launch();
  const page = await browser.newPage();
  const css = await cockpitCss();
  try {
    for (const locale of ["de", "en"] as const) {
      for (const surface of ["detail", "audit"]) {
        const title =
          surface === "audit" ? (locale === "de" ? "Technisch" : "Technical") : "Details";
        const html = renderToStaticMarkup(
          <UiProvider lang={locale}>
            <I18nContext.Provider value={i18nValue(locale)}>
              {surface === "detail" ? (
                <DetailPage title="Example">
                  <TechDetail kind="audit" rows={[["Code", "raw"]]} />
                </DetailPage>
              ) : (
                <AuditKindDetail kind="error" entry={ENTRY} />
              )}
            </I18nContext.Provider>
          </UiProvider>,
        );
        await styledContent(page, html, css);
        await installPaintedText(page);
        const toggle = page.locator("button[aria-expanded]");
        expect(await page.getByRole("button", { name: title, exact: true }).count()).toBe(1);
        await toggle.evaluate((node) => node.setAttribute("aria-label", "Debug"));
        expect(await toggle.textContent()).toBe(title);
        expect(await page.getByRole("button", { name: title, exact: true }).count()).toBe(0);
        await toggle.evaluate((node, name) => {
          node.setAttribute("aria-label", name);
          node.textContent = "Debug";
        }, title);
        expect(await page.getByRole("button", { name: title, exact: true }).count()).toBe(1);
        await styledContent(page, html, css);
        await installPaintedText(page);
        const escapes = () =>
          page.locator("body *").evaluateAll(
            (nodes) =>
              nodes.filter((node) => {
                const style = getComputedStyle(node);
                return (
                  window.calmPaintedText(node).trim() &&
                  style.fontFamily.split(",").some((family) =>
                    [
                      "monospace",
                      "ui-monospace",
                      "sfmono-regular",
                      "sf mono",
                      "menlo",
                      "consolas",
                      "courier new",
                      "courier",
                      "liberation mono",
                      "dejavu sans mono",
                    ].includes(
                      family
                        .trim()
                        .replace(/^["']|["']$/g, "")
                        .toLowerCase(),
                    ),
                  ) &&
                  !document
                    .querySelector('button[aria-expanded="true"]')
                    ?.parentElement?.querySelector(":scope > [data-layout]")
                    ?.contains(node)
                );
              }).length,
          );
        for (const width of [375, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await escapes(),
            `R6 at ${width}px: no visible technical text outside the closed disclosure`,
          ).toBe(0);
        }
        if (process.env.SOFAKIT_WORK)
          await page.screenshot({
            path: `${process.env.SOFAKIT_WORK}/evidence/${surface}-${locale}-1440.jpg`,
            type: "jpeg",
            quality: 70,
          });
        await toggle.focus();
        expect(await toggle.evaluate((node) => node === document.activeElement)).toBe(true);
        for (const display of ["inline", "contents"])
          for (const family of ["SFMono-Regular", "SF Mono", "Menlo", "Consolas", "Courier New"]) {
            await page.locator("body").evaluate(
              (body, { family, display }) => {
                const span = document.createElement("span");
                span.id = "named-font-control";
                span.style.display = display;
                span.style.fontFamily = `"${family}"`;
                span.textContent = "raw_engine_failure_42";
                body.append(span);
              },
              { family, display },
            );
            expect(await escapes(), `R6 named fixed-width family: ${family}`).toBe(1);
            await page.locator("#named-font-control").evaluate((node) => node.remove());
            expect(await escapes()).toBe(0);
          }
        for (const className of responsiveTechnicalClasses) {
          await styledContent(page, html, css);
          await installPaintedText(page);
          await page.locator("body").evaluate((body, family) => {
            const span = document.createElement("span");
            span.className = family;
            span.textContent = "raw_engine_failure_42";
            body.append(span);
          }, className);
          await page.setViewportSize({ width: 375, height: 900 });
          expect(
            await escapes(),
            "R6: no visible technical text outside the closed disclosure",
          ).toBe(0);
          await page.setViewportSize({ width: 1280, height: 900 });
          expect(await toggle.getAttribute("aria-expanded")).toBe("false");
          const count = await escapes();
          expect(count).toBe(1);
          expect(() =>
            expect(
              count,
              "R6 at 1280px: no visible technical text outside the closed disclosure",
            ).toBe(0),
          ).toThrow();
        }
      }
    }
  } finally {
    await page.close();
    await browser.close();
  }
}, 30_000);
