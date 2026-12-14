import { afterAll, beforeAll, expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { type Browser, chromium } from "playwright";

const { assertCategoryInventory } = await import(
  new URL("../exploratory/cockpit-skills-inventory-b/cases.mjs", import.meta.url).href
);
const source = readFileSync(
  new URL("../exploratory/cockpit-skills-inventory-b/journey.mjs", import.meta.url),
  "utf8",
);
const start = source.indexOf("  await goal('cockpit-skills-category-inventory-filter-b'");
const end = source.indexOf("\n  });", start) + "\n  });".length;
assert.ok(start >= 0 && end > start);
const goalStart = source.indexOf("async function goal(");
const goalEnd = source.indexOf("\ntry {", goalStart);
assert.ok(goalStart >= 0 && goalEnd > goalStart);
const amber = "Amber inventory notes";
const blue = "Blue inventory notes";
const inventory = [
  { title: amber, category: "field-notes" },
  { title: blue, category: "dispatch" },
];
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ args: ["--no-sandbox"] });
});
afterAll(async () => {
  await browser?.close();
});

type Receipt = {
  status: string;
  actual: {
    viewports: { width: number; initial: string[]; selected: string[]; restored: string[] }[];
  };
};

for (const fixture of [
  {
    name: "valid with hidden unrelated row",
    selected: [blue],
    restored: [amber, blue],
    status: "passed",
  },
  {
    name: "extra selected row",
    selected: [amber, blue],
    restored: [amber, blue],
    status: "failed",
  },
  { name: "empty selection", selected: [], restored: [amber, blue], status: "failed" },
  { name: "missing Amber on All", selected: [blue], restored: [blue], status: "failed" },
  { name: "missing Blue on All", selected: [blue], restored: [amber], status: "failed" },
  {
    name: "duplicate restored row",
    selected: [blue],
    restored: [amber, blue, blue],
    status: "failed",
  },
]) {
  test(`bug #1429: callback records both widths and classifies ${fixture.name}`, async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1150 } });
    page.setDefaultTimeout(500);
    const report: { attempts: Receipt[] } = { attempts: [] };
    try {
      const list = async () => {
        await page.setContent(`<main data-testid="knowledge-skills"><div data-slot="collection">
          <button id="dispatch">Dispatch 1</button><button id="all">All 2</button>
          <table><tbody></tbody></table></div></main>`);
        await page.evaluate(
          ({ initial, selected, restored }) => {
            const render = (titles: string[]) => {
              const tbody = document.querySelector("tbody")!;
              tbody.replaceChildren();
              for (const title of titles) {
                const row = tbody.insertRow();
                const cell = row.insertCell();
                cell.dataset.testid = "kn-skills-name";
                cell.textContent = title;
              }
              const hidden = tbody.insertRow();
              hidden.hidden = true;
              const cell = hidden.insertCell();
              cell.dataset.testid = "kn-skills-name";
              cell.textContent = "Hidden unrelated record";
            };
            render(initial);
            document.querySelector("#dispatch")!.addEventListener("click", () => render(selected));
            document.querySelector("#all")!.addEventListener("click", () => render(restored));
          },
          { initial: [amber, blue], selected: fixture.selected, restored: fixture.restored },
        );
      };
      await runInNewContext(
        `(async () => { ${source.slice(goalStart, goalEnd)}\n${source.slice(start, end)} })()`,
        {
          selectedCases: ["cockpit-skills-category-inventory-filter-b"],
          report,
          page,
          collection: page.locator('[data-slot="collection"]'),
          list,
          shot: async () => {},
          inventory,
          a: inventory[0],
          b: inventory[1],
          ui: "fixture",
          assertCategoryInventory,
        },
      );
      expect(report.attempts).toHaveLength(1);
      expect(report.attempts[0]?.status).toBe(fixture.status);
      expect(report.attempts[0]?.actual.viewports).toEqual(
        [1280, 375].map((width) => ({
          width,
          initial: [amber, blue],
          selected: fixture.selected,
          restored: fixture.restored,
        })),
      );
      expect(page.viewportSize()).toEqual({ width: 1440, height: 1150 });
    } finally {
      await page.close();
    }
  });
}
