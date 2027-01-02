import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { chromium } from "playwright";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GroupedList, GroupedListItem } from "../../packages/ui/src/organisms/grouped-list.tsx";

// Runs the select() each conversation harness ships against the Cockpit's own row component.
// The row button also announces the relative time and the excerpt, so its accessible name is
// never the bare title (#1798).
const title = "Inventory count 8cc0aec3";
const rows = [
  { id: "longer-title", title: `${title} revised`, excerpt: "Counted again" },
  { id: "excerpt-only", title: "Delivery notes", excerpt: title },
  { id: "wanted", title, excerpt: "Please acknowledge separate marker BETA" },
];
const path = (id) => `/cockpit/chat/${id}`;

const markup = renderToStaticMarkup(
  createElement(
    "div",
    { "data-testid": "conversation-list" },
    createElement(GroupedList, {
      label: "Conversations",
      testId: "conversation",
      groups: [{ id: "today", label: "Today", items: rows }],
      itemKey: (row) => row.id,
      renderItem: (row) =>
        createElement(GroupedListItem, {
          testId: `conversation-item-${rows.indexOf(row)}`,
          title: row.title,
          meta: "now",
          lead: createElement("span", null, row.excerpt),
          menu: createElement("button", { type: "button", "aria-label": `Actions: ${row.title}` }),
          onSelect() {},
        }),
    }),
  ),
);

function shippedSelect(harness) {
  const source = readFileSync(
    new URL(`../exploratory/conversation-workspace/${harness}`, import.meta.url),
    "utf8",
  );
  const start = source.indexOf("async function select(");
  const end = source.indexOf("\n}", start) + 2;
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return runInNewContext(`(${source.slice(start, end)})`, { path });
}

let browser;
beforeAll(async () => {
  browser = await chromium.launch({ args: ["--no-sandbox"] });
});
afterAll(async () => {
  await browser?.close();
});

for (const harness of ["journey.mjs", "history.mjs"]) {
  test(`bug #1798: ${harness} opens the conversation whose row title matches`, async () => {
    const page = await browser.newPage();
    page.setDefaultTimeout(2000);
    try {
      await page.route("http://cockpit.test/**", (route) =>
        route.fulfill({ contentType: "text/html", body: markup }),
      );
      await page.goto("http://cockpit.test/cockpit/chat");
      await page.evaluate(
        (paths) => {
          for (const [position, target] of paths.entries()) {
            document
              .querySelector(`[data-testid="conversation-item-${position}"]`)
              .addEventListener("click", () => history.pushState(null, "", target));
          }
        },
        rows.map((row) => path(row.id)),
      );
      await shippedSelect(harness)(page, "wanted", title);
      expect(new URL(page.url()).pathname).toBe(path("wanted"));
    } finally {
      await page.close();
    }
  }, 20000);
}
