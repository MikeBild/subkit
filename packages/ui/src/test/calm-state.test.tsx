import { expect, test } from "bun:test";
import { Pill } from "@ui/atoms/pill";
import { StatusDot } from "@ui/atoms/status-dot";
import { useCollection } from "@ui/hooks/use-collection";
import { EntityCell } from "@ui/molecules/entity-cell";
import { Collection, type CollectionEntry } from "@ui/organisms/collection";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { cockpitCss, styledContent } from "./cockpit-css.test-support";

function occurrences(html: string, state: string) {
  const doc = new JSDOM(html).window.document;
  for (const hidden of doc.querySelectorAll(".sr-only, [hidden], .hidden")) hidden.remove();
  const text = doc.body.textContent ?? "";
  return (
    text.split(state).length -
    1 +
    [...doc.querySelectorAll("[aria-label], [title], .rounded-full")].filter((el) => {
      const name = el.getAttribute("aria-label") ?? el.getAttribute("title");
      if (name) return name === state && !el.textContent?.includes(state);
      const label = el.parentElement;
      if (
        el.matches('[aria-hidden="true"].rounded-full') &&
        label?.matches(".inline-flex") &&
        label.textContent?.trim() === state &&
        label.querySelectorAll(".rounded-full").length === 1
      )
        return false;
      const badge = el.parentElement?.closest(".rounded-full.border");
      if (badge?.textContent?.includes(state)) return false;
      return (
        text.includes(state) &&
        el.classList.contains("rounded-full") &&
        [...el.classList].some((token) => token.startsWith("bg-")) &&
        !el.textContent?.trim()
      );
    }).length
  );
}
const items: CollectionEntry[] = [
  { title: "First item", state: { label: "Ready", tone: "success" } },
  { title: "Second item", state: { label: "Paused", tone: "warning" } },
  { title: "Third item" },
];
function Fixture({
  view,
  entries = items,
}: {
  view: "tiles" | "rows";
  entries?: CollectionEntry[];
}) {
  const model = useCollection(
    entries,
    { id: (item) => item.title, text: (item) => item.title, filters: [], groupings: [] },
    { defaultState: { view } },
  );
  return <Collection model={model} entry={(item) => item} />;
}
for (const view of ["tiles", "rows"] as const) {
  test(`AC-4: Collection ${view} shows each item state once, absent states need no indicator`, () => {
    const html = renderToStaticMarkup(<Fixture view={view} />);
    const rows = [...new JSDOM(html).window.document.querySelectorAll("li")];
    expect(rows).toHaveLength(items.length);
    for (const [index, item] of items.entries()) {
      const row = rows[index]!;
      expect(row.textContent).toContain(item.title);
      for (const state of ["Ready", "Paused"])
        expect(occurrences(row.outerHTML, state)).toBe(item.state?.label === state ? 1 : 0);
    }
    expect(
      occurrences(
        renderToStaticMarkup(<Fixture view={view} entries={[{ title: "Empty" }]} />),
        "Ready",
      ),
    ).toBe(0);
  });
  test(`AC-4/9: ${view} fixture with both badge and sentence is rejected`, () => {
    const html = renderToStaticMarkup(
      <Fixture
        view={view}
        entries={[{ title: "Item", state: { label: "Ready", tone: "success" }, meta: "Ready" }]}
      />,
    );
    expect(occurrences(html, "Ready")).toBe(2);
  });
}
test("AC-4: EntityCell renders one state and detects a duplicate sentence or named dot", () => {
  expect(occurrences(renderToStaticMarkup(<EntityCell name="Item" meta="Ready" />), "Ready")).toBe(
    1,
  );
  expect(occurrences(renderToStaticMarkup(<EntityCell name="Item" />), "Ready")).toBe(0);
  expect(
    occurrences(
      renderToStaticMarkup(
        <EntityCell
          name="Item"
          meta={
            <>
              <span>Ready</span>
              <span role="img" aria-label="Ready" />
            </>
          }
        />,
      ),
      "Ready",
    ),
  ).toBe(2);
});

for (const view of ["tiles", "rows"] as const) {
  test(`AC-4: repeated state on different ${view} items is not duplication`, () => {
    const html = renderToStaticMarkup(
      <Fixture
        view={view}
        entries={[
          { title: "First", state: { label: "Ready", tone: "success" } },
          { title: "Second", state: { label: "Ready", tone: "success" } },
        ]}
      />,
    );
    const doc = new JSDOM(html).window.document;
    const rows = [...doc.querySelectorAll("li")];
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(occurrences(row.outerHTML, "Ready")).toBe(1);
  });
}

test("AC-4/9: aria-hidden does not hide a second visual state", () => {
  for (const html of [
    '<span>Ready</span><span aria-hidden="true">Ready</span>',
    '<span>Ready</span><span role="img" title="Ready" />',
    '<span>Ready</span><span aria-hidden="true" aria-label="Ready"></span>',
  ])
    expect(occurrences(html, "Ready")).toBe(2);
});

test("AC-4/9: rejects an unnamed row StatusDot and a title-only EntityCell dot", () => {
  expect(
    occurrences(
      renderToStaticMarkup(
        <Fixture
          view="rows"
          entries={[
            {
              title: "Item",
              state: { label: "Ready", tone: "success" },
            },
          ]}
        />,
      ).replace("</li>", `${renderToStaticMarkup(<StatusDot tone="success" />)}</li>`),
      "Ready",
    ),
  ).toBe(2);
  expect(
    occurrences(
      renderToStaticMarkup(
        <EntityCell
          name="Item"
          meta={
            <>
              <span>Ready</span>
              <span title="Ready" className="inline-block size-2 rounded-full bg-warning" />
            </>
          }
        />,
      ),
      "Ready",
    ),
  ).toBe(2);
});

for (const view of ["tiles", "rows"] as const) {
  test(`AC-4/9: ${view} status is one indicator per item and duplicate status is rejected`, () => {
    const render = (duplicate: boolean) =>
      new JSDOM(
        renderToStaticMarkup(
          <Fixture
            view={view}
            entries={[
              {
                title: "First",
                status: { label: "Ready", tone: "success" },
                ...(duplicate ? { meta: "Ready" } : {}),
              },
              { title: "Second", status: { label: "Ready", tone: "success" } },
              { title: "Third", status: { label: "Paused", tone: "warning" } },
              { title: "Empty" },
            ]}
          />,
        ),
      ).window.document;
    for (const duplicate of [false, true]) {
      const rows = [...render(duplicate).querySelectorAll("li")];
      expect(rows).toHaveLength(4);
      expect(rows.map((row) => occurrences(row.outerHTML, "Ready"))).toEqual(
        duplicate ? [2, 1, 0, 0] : [1, 1, 0, 0],
      );
      expect(rows.map((row) => occurrences(row.outerHTML, "Paused"))).toEqual([0, 0, 1, 0]);
    }
    const both = renderToStaticMarkup(
      <Fixture
        view={view}
        entries={[
          {
            title: "First",
            status: { label: "Ready", tone: "success" },
            state: { label: "Ready", tone: "success" },
          },
        ]}
      />,
    );
    expect(occurrences(both, "Ready")).toBe(2);
  });
}

test.each(["tiles", "rows"] as const)(
  "AC-4/9: Chromium counts Collection %s status per item at mobile and desktop widths",
  async (view) => {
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
            { title: "First", status: { label: "Ready", tone: "success" } },
            { title: "Second", status: { label: "Ready", tone: "success" } },
            { title: "Third", status: { label: "Paused", tone: "warning" } },
            { title: "Empty" },
          ]}
        />,
      );
      const counts = (label: string) =>
        page.locator("li").evaluateAll(
          (rows, state) =>
            rows.map((row) => {
              const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
              let count = 0;
              while (walker.nextNode()) {
                const node = walker.currentNode;
                const parent = node.parentElement;
                if (!parent?.checkVisibility({ checkVisibilityCSS: true })) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                if (![...range.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0))
                  continue;
                count += (node.textContent ?? "").split(state).length - 1;
              }
              const visible = (el: Element) =>
                el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
                [...el.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0);
              const dots = [...row.querySelectorAll(".rounded-full")].filter(
                (el) =>
                  visible(el) &&
                  !el.textContent?.trim() &&
                  [...el.classList].some((token) => token.startsWith("bg-")),
              );
              const grouped = new Set<Element>();
              for (const dot of dots) {
                const parent = dot.parentElement;
                // The first dot and its adjacent label form one indicator, including Pill.
                if (
                  parent?.matches(".inline-flex") &&
                  parent.textContent?.trim() === state &&
                  !grouped.has(parent)
                ) {
                  grouped.add(parent);
                  continue;
                }
                const name = dot.getAttribute("aria-label") ?? dot.getAttribute("title");
                if (name ? name === state : row.textContent?.includes(state)) count++;
              }
              return count;
            }),
          label,
        );
      for (const width of [375, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await styledContent(page, html, css);
        expect(await counts("Ready"), `R4 ${view} at ${width}px`).toEqual([1, 1, 0, 0]);
        expect(await counts("Paused")).toEqual([0, 0, 1, 0]);
        if (width === 1440 && process.env.SOFAKIT_WORK)
          await page.screenshot({
            path: `${process.env.SOFAKIT_WORK}/evidence/collection-${view}-1440.jpg`,
            type: "jpeg",
            quality: 70,
          });

        for (const markup of [
          "Ready",
          renderToStaticMarkup(<StatusDot tone="success" />),
          renderToStaticMarkup(<Pill tone="success">Ready</Pill>),
        ]) {
          await styledContent(page, html, css);
          await page
            .locator("li")
            .first()
            .evaluate((item, markup) => {
              const duplicate = document.createElement("span");
              duplicate.className = "hidden md:inline";
              duplicate.innerHTML = markup;
              item.append(duplicate);
            }, markup);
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
