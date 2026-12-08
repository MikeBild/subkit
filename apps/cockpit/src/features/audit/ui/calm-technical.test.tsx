import { expect, test } from "bun:test";
import { UiProvider } from "@ui/lib/ui-context";
import { TechDetail } from "@ui/molecules/error-notice";
import { DetailPage } from "@ui/templates/detail-page";
import { technicalErrors } from "@ui/test/calm-technical.test-support";
import { cockpitCss, styledContent } from "@ui/test/cockpit-css.test-support";
import { isolatedDom, setupDom } from "@ui/test/dom-harness";
import { JSDOM } from "jsdom";
import { act } from "react";
import { i18nValue } from "@/components/cockpit/patterns/test-utils";
import { I18nContext } from "@/lib/i18n-context";
import { ENTRY } from "../model/audit-entries-fixtures";
import { AuditKindDetail } from "./audit-kind-detail";

const domTest = isolatedDom(import.meta.path);
for (const locale of ["de", "en"] as const)
  for (const surface of ["detail", "audit"])
    for (const raw of ["raw_engine_failure_42", "HTTP 418"]) {
      domTest(
        `AC-5: ${surface} ${locale} ${raw} technical content is named, closed, and opens and closes`,
        async () => {
          const dom = await setupDom();
          try {
            await dom.render(
              <UiProvider lang={locale}>
                <I18nContext.Provider value={i18nValue(locale)}>
                  {surface === "detail" ? (
                    <DetailPage title="Example">
                      <p>Everyday content</p>
                      <TechDetail kind="audit" rows={[["Code", raw]]} />
                    </DetailPage>
                  ) : (
                    <AuditKindDetail kind="error" entry={{ ...ENTRY, reason: raw }} />
                  )}
                </I18nContext.Provider>
              </UiProvider>,
            );
            const title =
              surface === "audit" ? (locale === "de" ? "Technisch" : "Technical") : "Details";
            expect(technicalErrors(dom.document, title)).toEqual([]);
            expect(dom.document.body.textContent).not.toContain(raw);
            const toggle = dom.document.querySelector<HTMLButtonElement>("button[aria-expanded]");
            if (!toggle) throw new Error("Missing disclosure");
            await act(async () => toggle.click());
            expect(technicalErrors(dom.document, title, true)).toEqual([]);
            expect(dom.document.body.textContent).toContain(raw);
            await act(async () => toggle.click());
            expect(technicalErrors(dom.document, title)).toEqual([]);
            expect(dom.document.body.textContent).not.toContain(raw);
          } finally {
            await dom.unmount();
            dom.window.close();
          }
        },
      );
    }
test("AC-5/9: rejects expanded, misnamed, duplicate and escaped technical fixtures", () => {
  const valid = '<div><button aria-expanded="false">Details</button></div>';
  const check = (html: string) => technicalErrors(new JSDOM(html).window.document, "Details");
  expect(check(valid)).toEqual([]);
  for (const invalid of [
    valid.replace("false", "true"),
    valid.replace("Details", "Debug"),
    valid + valid,
    `${valid}<code>raw</code>`,
    `${valid}<span class="font-mono">raw</span>`,
    `${valid}<pre>raw</pre>`,
  ])
    expect(check(invalid).length).toBeGreaterThan(0);
});

domTest("AC-5: a DetailPage without technical content has no empty disclosure", async () => {
  const dom = await setupDom();
  try {
    await dom.render(
      <DetailPage title="Example">
        <p>Everyday content</p>
      </DetailPage>,
    );
    expect(dom.document.querySelectorAll("button[aria-expanded]")).toHaveLength(0);
    expect(dom.document.querySelectorAll("code, pre, .font-mono")).toHaveLength(0);
  } finally {
    await dom.unmount();
    dom.window.close();
  }
});

test("AC-5/9: open-state technical siblings are outside the disclosed panel", () => {
  const panel = '<div data-layout="stacked"><code>inside</code></div>';
  const check = (sibling: string) =>
    technicalErrors(
      new JSDOM(`<div><button aria-expanded="true">Details</button>${sibling}${panel}</div>`).window
        .document,
      "Details",
      true,
    );
  expect(check("")).toEqual([]);
  for (const sibling of [
    "<code>outside</code>",
    "<pre>outside</pre>",
    '<span class="font-mono">outside</span>',
    '<span style="font-family:monospace">outside</span>',
    '<span style="font-family:var(--font-mono)">outside</span>',
  ]) {
    expect(check(sibling)).toContain("escaped technical content");
  }
});

test("AC-5/9: rejects native duplicate disclosures and semantic monospace escapes", () => {
  const valid = '<div><button aria-expanded="false">Details</button></div>';
  for (const extra of [
    "<details><summary>Details</summary>HTTP 501</details>",
    ...["kbd", "samp", "tt"].map((tag) => `<${tag}>raw</${tag}>`),
  ]) {
    expect(
      technicalErrors(new JSDOM(valid + extra).window.document, "Details").length,
    ).toBeGreaterThan(0);
  }
});

for (const locale of ["de", "en"] as const)
  domTest(
    `AC-6/7: audit UTC copy is rendered only inside technical details in ${locale}`,
    async () => {
      const dom = await setupDom();
      const original = i18nValue(locale);
      const marker = "HTTP {reason}";
      try {
        await dom.render(
          <UiProvider lang={locale}>
            <I18nContext.Provider
              value={{
                ...original,
                t: (key, values) =>
                  key === "audit.timeline.utc" ? marker : original.t(key, values),
              }}
            >
              <AuditKindDetail kind="error" entry={ENTRY} />
            </I18nContext.Provider>
          </UiProvider>,
        );
        expect(dom.document.body.textContent).not.toContain(marker);
        const toggle = dom.document.querySelector<HTMLButtonElement>("button[aria-expanded]");
        if (!toggle) throw new Error("Missing disclosure");
        await act(async () => toggle.click());
        const panel = toggle.parentElement?.querySelector(":scope > [data-layout]");
        expect(panel?.textContent).toContain(marker);
        panel?.remove();
        expect(dom.document.body.textContent).not.toContain(marker);
      } finally {
        await dom.unmount();
        dom.window.close();
      }
    },
  );

for (const locale of ["de", "en"] as const) {
  test(`AC-5/9: ${locale} disclosure uses its accessible name, not just visible text`, () => {
    const title = "Details";
    const check = (attributes: string, text = title, label = title) =>
      technicalErrors(
        new JSDOM(
          `<span id="label" hidden>${label}</span><div><button aria-expanded="false" ${attributes}>${text}</button></div>`,
        ).window.document,
        title,
      );
    expect(check("")).toEqual([]);
    expect(check(`aria-label="${title}"`, "Debug")).toEqual([]);
    expect(check('aria-label="Debug"')).toContain("disclosure name");
    expect(check('aria-labelledby="label"', "Debug")).toEqual([]);
    expect(check('aria-labelledby="label"', title, "Debug")).toContain("disclosure name");
  });
}

test("AC-5/9: responsive monospace utilities outside the disclosure are rejected", () => {
  for (const className of ["md:font-mono", "hidden md:block md:font-mono", "lg:font-mono"]) {
    const doc = new JSDOM(
      `<div><button aria-expanded="false">Details</button></div><span class="${className}">raw</span>`,
    ).window.document;
    expect(technicalErrors(doc, "Details")).toContain("escaped technical content");
  }
});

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
        const escapes = () =>
          page.locator("body *").evaluateAll(
            (nodes) =>
              nodes.filter((node) => {
                const style = getComputedStyle(node);
                return (
                  node.textContent?.trim() &&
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
                  node.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
                  [...node.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0) &&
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
        for (const family of ["SFMono-Regular", "SF Mono", "Menlo", "Consolas", "Courier New"]) {
          await page.locator("body").evaluate((body, family) => {
            const span = document.createElement("span");
            span.id = "named-font-control";
            span.style.fontFamily = `"${family}"`;
            span.textContent = "raw_engine_failure_42";
            body.append(span);
          }, family);
          expect(await escapes(), `R6 named fixed-width family: ${family}`).toBe(1);
          await page.locator("#named-font-control").evaluate((node) => node.remove());
          expect(await escapes()).toBe(0);
        }
        for (const className of [
          "hidden md:block md:[font-family:monospace]",
          "hidden md:block md:[font-family:Courier_New]",
        ]) {
          await styledContent(page, html, css);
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

for (const locale of ["de", "en"] as const)
  domTest(`AC-5: non-error change retains its reason in ${locale}`, async () => {
    const dom = await setupDom();
    const reason = "Updated handling for HTTP 418";
    try {
      await dom.render(
        <UiProvider lang={locale}>
          <I18nContext.Provider value={i18nValue(locale)}>
            <AuditKindDetail kind="change" entry={{ ...ENTRY, reason }} />
          </I18nContext.Provider>
        </UiProvider>,
      );
      expect(dom.document.querySelector('[data-testid="audit-kind-facts"]')?.textContent).toContain(
        reason,
      );
    } finally {
      await dom.unmount();
      dom.window.close();
    }
  });
