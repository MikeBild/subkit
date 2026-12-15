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
const goalSource = source.slice(
  source.indexOf("async function goal("),
  source.indexOf("\ntry {\n  const local"),
);
const caseId = "cockpit-skills-unicode-inventory-search-b";
const { verdictFor } = await import(
  new URL("../exploratory/cockpit-skills-inventory-b/cases.mjs", import.meta.url).href
);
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
  "report",
  "out",
  `const selectedCases = ["${caseId}"]; ${goalSource}
return (async () => { ${source.slice(start, end)} })();`,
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
    ["same-title wrong API identity", [amber.title], false],
    ["wrong detail destination", [amber.title], false],
    ["incomplete opened body", [amber.title], false],
    ["missing row", [], false],
    ["hidden matching row", [], false],
    ["hidden matching link", [], false],
    ["retained Blue row", [amber.title, blue.title], false],
    ["delayed extra row after transient match", [amber.title, blue.title], false],
    ["delayed matching row", [amber.title], true],
    ["duplicate row", [amber.title, amber.title], false],
  ] as const) {
    test(`bug #1428: Unicode journey ${label} at ${width}px`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(10000);
      try {
        const renderRows = (names: readonly string[]) =>
          names
            .map(
              (title) =>
                `<tr><td><a data-testid="kn-skills-name" href="/skills/${label === "wrong detail destination" ? "different-id" : "amber"}">${title}</a><p>Field notes · v1</p></td><td><a href="#skill">Open</a></td></tr>`,
            )
            .join("");
        await page.route("http://skills.test/**", async (route) => {
          if (new URL(route.request().url()).pathname === "/v1/skills") {
            await new Promise((resolve) =>
              setTimeout(resolve, label === "delayed matching row" ? 200 : 20),
            );
            const html =
              label === "hidden matching row"
                ? renderRows([amber.title]).replace("<tr>", "<tr hidden>")
                : label === "hidden matching link"
                  ? renderRows([amber.title]).replace("<a ", '<a style="visibility:hidden" ')
                  : renderRows(titles);
            await route.fulfill({ json: { html } });
          } else if (new URL(route.request().url()).pathname.startsWith("/skills/")) {
            await route.fulfill({
              contentType: "text/html; charset=utf-8",
              body: `<main><div class="md-doc">${label === "incomplete opened body" ? "Check the Z\u00fcrich welcome list." : amber.body}</div></main>`,
            });
          } else {
            await route.fulfill({
              contentType: "text/html; charset=utf-8",
              body: `<main data-testid="knowledge-skills"><div data-slot="collection">
              <input type="search" aria-label="Search skills">
              <table aria-label="Skills"><thead><tr><th>Skill</th><th>Actions</th></tr></thead><tbody>
              ${renderRows([amber.title, blue.title])}
              </tbody></table></div></main>
              <script>document.querySelector('input').addEventListener('input', async (event) => {
                if (${JSON.stringify(label)} !== 'retained Blue row') document.querySelector('tbody').innerHTML = '';
                const result = await fetch('/v1/skills?q=' + encodeURIComponent(event.target.value));
                const data = await result.json();
                if (${JSON.stringify(label)} === 'delayed extra row after transient match') {
                  document.querySelector('tbody').innerHTML = ${JSON.stringify(renderRows([amber.title]))};
                }
                setTimeout(() => { document.querySelector('tbody').innerHTML = data.html; },
                  ${JSON.stringify(label)} === 'delayed matching row' ||
                  ${JSON.stringify(label)} === 'delayed extra row after transient match' ? 250 : 0);
              });</script>`,
            });
          }
        });
        await page.goto("http://skills.test/skills");
        // Screenshots are unrelated to the verdict and must not write test artifacts.
        page.screenshot = async () => Buffer.from("");
        const report: {
          attempts: Array<{
            status: string;
            error?: string;
            actual?: {
              query: string;
              rows: string[];
              apiMatches: string[];
              apiMatchIds: string[];
              readback: string | null;
              detailUrl: string | null;
            };
          }>;
        } = { attempts: [] };
        await runCase(
          page,
          page.locator('[data-slot="collection"]'),
          async () => {},
          async () => ({
            items: [
              label === "same-title wrong API identity" ? { ...amber, id: "different-id" } : amber,
            ],
          }),
          "/v1/skills",
          {},
          [amber, blue],
          amber,
          blue,
          "Z\u00fcrich",
          assert,
          report,
          "unused",
        );
        const row = report.attempts[0];
        assert.ok(row, "The shipped goal handler must record an attempt");
        expect(row.status).toBe(passes ? "passed" : "failed");
        expect(verdictFor([caseId], report.attempts)).toBe(passes ? "passed" : "failed");
        expect(row.actual?.rows).toEqual([...titles]);
        expect(row.actual?.apiMatches).toEqual([amber.title]);
        expect(row.actual?.apiMatchIds).toEqual([
          label === "same-title wrong API identity" ? "different-id" : "amber",
        ]);
        if (passes) {
          expect(row.error).toBeUndefined();
          expect(page.url()).toBe("http://skills.test/skills/amber");
          expect(row.actual?.detailUrl).toBe(page.url());
          expect(row.actual?.readback).toBe(amber.body);
        } else {
          expect(row.error).toBeDefined();
          if (label === "incomplete opened body") {
            expect(row.actual?.readback).toBe("Check the Z\u00fcrich welcome list.");
          } else {
            expect(row.actual?.readback).toBeNull();
          }
        }
      } finally {
        await page.close();
      }
    }, 15000);
  }
}
