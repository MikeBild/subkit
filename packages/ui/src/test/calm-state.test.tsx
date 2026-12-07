import { expect, test } from "bun:test";
import { useCollection } from "@ui/hooks/use-collection";
import { EntityCell } from "@ui/molecules/entity-cell";
import { Collection, type CollectionEntry } from "@ui/organisms/collection";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";

function occurrences(html: string, state: string) {
  const doc = new JSDOM(html).window.document;
  for (const hidden of doc.querySelectorAll(".sr-only, [hidden], .hidden")) hidden.remove();
  const text = doc.body.textContent ?? "";
  return (
    text.split(state).length -
    1 +
    [...doc.querySelectorAll("[aria-label], [role=img][title]")].filter(
      (el) => (el.getAttribute("aria-label") ?? el.getAttribute("title")) === state,
    ).length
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
