import { afterAll, beforeAll, expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type Browser, chromium } from "playwright";

// Execute the shipped case with real browser locators; only Engine setup and HTTP
// are substituted so this regression can also run without the Docker launcher.
const source = readFileSync(
  new URL("../exploratory/cockpit-skills-inventory-b/journey.mjs", import.meta.url),
  "utf8",
);
const start = source.indexOf("  const names=");
const end = source.indexOf("  await goal('cockpit-skills-category", start);
const runCase = new Function(
  "page",
  "collection",
  "list",
  "ok",
  "route",
  "peer",
  "inventory",
  "a",
  "b",
  "query",
  "assert",
  "goal",
  "out",
  `return (async () => { ${source.slice(start, end)} })();`,
);
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
});
afterAll(async () => {
  await browser?.close();
});

const amber = {
  id: "amber",
  title: "Amber inventory notes",
  body: "Check the Z\u00fcrich welcome list for José.",
};
const blue = { id: "blue", title: "Blue inventory notes" };
for (const width of [1280, 375]) {
  for (const [label, titles, passes] of [
    ["matching row", [amber.title], true],
    ["missing row", [], false],
    ["extra row", [amber.title, "Unexpected inventory notes"], false],
    ["duplicate row", [amber.title, amber.title], false],
  ] as const) {
    test(`bug #1428: Unicode journey ${label} at ${width}px`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(500);
      try {
        await page.setContent(`<main data-testid="knowledge-skills"><div data-slot="collection">
          <input type="search" aria-label="Search skills">
          <table aria-label="Skills"><thead><tr><th>Skill</th><th>Actions</th></tr></thead><tbody>
          ${titles.map((title) => `<tr><td><a data-testid="kn-skills-name" href="#skill">${title}</a><p>Field notes · v1</p></td><td><a href="#skill">Open</a></td></tr>`).join("")}
          </tbody></table></div></main>`);
        // Screenshots are unrelated to the verdict and must not write test artifacts.
        page.screenshot = async () => Buffer.from("");
        let error: unknown;
        const row: { actual?: { rows: string[] } } = {};
        try {
          await runCase(
            page,
            page.locator('[data-slot="collection"]'),
            async () => {},
            async () => ({ items: [amber] }),
            "/v1/skills",
            {},
            [amber, blue],
            amber,
            blue,
            "Z\u00fcrich",
            assert,
            async (
              _id: string,
              _contract: string,
              _expected: string,
              check: (row: object) => Promise<void>,
            ) => check(row),
            "unused",
          );
        } catch (caught) {
          error = caught;
        }
        if (passes) {
          expect(error).toBeUndefined();
          expect(row.actual?.rows).toEqual(["Amber inventory notes"]);
        } else {
          expect(error).toBeDefined();
        }
      } finally {
        await page.close();
      }
    });
  }
}
