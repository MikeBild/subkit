import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Pill } from "../../packages/ui/src/atoms/pill";
import { StatusDot } from "../../packages/ui/src/atoms/status-dot";
import { Fixture } from "../../packages/ui/src/test/calm-collection.test-support";
import {
  cockpitCss,
  responsiveStateClass,
  styledContent,
} from "../../packages/ui/src/test/cockpit-css.test-support";

test.each(
  (["tiles", "rows"] as const).flatMap((view) =>
    (["status", "state"] as const).map((field) => ({ view, field })),
  ),
)(
  "AC-4/9: Chromium counts Collection %j per item at mobile and desktop widths",
  async ({ view, field }) => {
    const { chromium } = await import("playwright");
    const browser = process.env.SUBKIT_TEST_BROWSER_WS
      ? await chromium.connect(process.env.SUBKIT_TEST_BROWSER_WS, { exposeNetwork: "<loopback>" })
      : await chromium.launch();
    try {
      const css = await cockpitCss();
      const page = await browser.newPage();
      const html = renderToStaticMarkup(
        <Fixture
          view={view}
          entries={[
            { title: "First", [field]: { label: "Ready", tone: "success" } },
            { title: "Second", [field]: { label: "Ready", tone: "success" } },
            { title: "Third", [field]: { label: "Paused", tone: "warning" } },
            { title: "Empty" },
          ]}
        />,
      );
      const counts = (label: string) =>
        page.locator("li").evaluateAll(
          (rows, state) =>
            rows.map((row) => {
              const visible = (el: Element) =>
                el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
                [...el.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0);
              const visibleText = (root: Element) => {
                const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
                let text = "";
                while (walker.nextNode()) {
                  const node = walker.currentNode;
                  const parent = node.parentElement;
                  if (!parent || getComputedStyle(parent).visibility !== "visible") continue;
                  let painted = true;
                  for (
                    let ancestor: Element | null = parent;
                    ancestor;
                    ancestor = ancestor.parentElement
                  ) {
                    const style = getComputedStyle(ancestor);
                    if (
                      style.display === "none" ||
                      Number(style.opacity) === 0 ||
                      style.contentVisibility === "hidden"
                    ) {
                      painted = false;
                      break;
                    }
                  }
                  if (!painted) continue;
                  const range = document.createRange();
                  range.selectNodeContents(node);
                  if ([...range.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0))
                    text += node.textContent ?? "";
                }
                return text;
              };
              let count = visibleText(row).split(state).length - 1;
              const dots = [...row.querySelectorAll(".rounded-full")].filter(
                (el) =>
                  visible(el) &&
                  !el.textContent?.trim() &&
                  [...el.classList].some((token) => token.startsWith("bg-")),
              );
              const grouped = new Set<Element>();
              for (const dot of dots) {
                const parent = dot.parentElement;
                if (
                  parent?.matches(".inline-flex") &&
                  visibleText(parent).includes(state) &&
                  !grouped.has(parent)
                ) {
                  grouped.add(parent);
                  continue;
                }
                const name = dot.getAttribute("aria-label") ?? dot.getAttribute("title");
                if (name ? name === state : visibleText(row).includes(state)) count++;
              }
              return count;
            }),
          label,
        );
      for (const width of [375, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await styledContent(page, html, css);
        expect(await counts("Ready"), `R4 ${view} ${field} at ${width}px`).toEqual([1, 1, 0, 0]);
        expect(await counts("Paused")).toEqual([0, 0, 1, 0]);
        if (width === 1440 && process.env.SOFAKIT_WORK)
          await page.screenshot({
            path: `${process.env.SOFAKIT_WORK}/evidence/collection-${view}-${field}-1440.jpg`,
            type: "jpeg",
            quality: 70,
          });

        for (const style of ["display:none", "opacity:0", "visibility:hidden"]) {
          for (const ancestor of [false, true]) {
            await styledContent(page, html, css);
            await page
              .locator("li")
              .first()
              .evaluate(
                (item, { style, ancestor }) => {
                  const duplicate = document.createElement("span");
                  duplicate.setAttribute("style", style);
                  duplicate.innerHTML = ancestor
                    ? '<span style="display:contents"><span>Ready</span></span>'
                    : "Ready";
                  (item.querySelector(".inline-flex") ?? item).append(duplicate);
                },
                { style, ancestor },
              );
            expect(await counts("Ready"), `unpainted ${style}, ancestor=${ancestor}`).toEqual([
              1, 1, 0, 0,
            ]);
          }
        }

        for (const markup of [
          "Ready",
          '<span style="display:contents"><span style="display:contents">Ready</span></span>',
          renderToStaticMarkup(<StatusDot tone="success" />),
          renderToStaticMarkup(<Pill tone="success">Ready</Pill>),
        ]) {
          await styledContent(page, html, css);
          await page
            .locator("li")
            .first()
            .evaluate(
              (item, { markup, field, className }) => {
                const duplicate = document.createElement("span");
                duplicate.className = className;
                duplicate.innerHTML = markup;
                const target =
                  field === "state" && markup === "Ready"
                    ? item.querySelector(".rounded-full.border")!
                    : item;
                target.append(duplicate);
              },
              { markup, field, className: responsiveStateClass },
            );
          const actual = await counts("Ready");
          if (width === 375) expect(actual).toEqual([1, 1, 0, 0]);
          else {
            expect(actual).toEqual([2, 1, 0, 0]);
            expect(() =>
              expect(actual, `R4 ${view} at 1280px: one status per item`).toEqual([1, 1, 0, 0]),
            ).toThrow();
          }
        }
      }
    } finally {
      await browser.close();
    }
  },
  30_000,
);
