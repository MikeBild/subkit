import { afterAll, beforeAll, expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { type Browser, chromium } from "playwright";

// Execute the shipped status case with real browser locators against rendered Skills
// tables; only Engine setup and HTTP are substituted so this runs without Docker.
const checks = await import(
  new URL("../exploratory/cockpit-skills-inventory-b/cases.mjs", import.meta.url).href
);
const source = readFileSync(
  new URL("../exploratory/cockpit-skills-inventory-b/journey.mjs", import.meta.url),
  "utf8",
);
const caseId = "cockpit-skills-status-inventory-group-b";
const start = source.indexOf(`  await goal('${caseId}'`);
const end = source.indexOf("\n  });", start) + "\n  });".length;
assert.ok(start >= 0 && end > start);
const goalStart = source.indexOf("async function goal(");
const goalEnd = source.indexOf("\ntry {", goalStart);
assert.ok(goalStart >= 0 && goalEnd > goalStart);

const amber = { id: "amber-id", title: "Amber inventory notes", status: "active" };
const blue = { id: "blue-id", title: "Blue inventory notes", status: "draft" };
type Skill = typeof amber;
type Group = { label: string; skills: Skill[] };
type Fixture = {
  name: string;
  groups: Group[];
  status: "passed" | "failed" | "inconclusive";
  error?: string;
  delay?: number;
  inventory?: Skill[];
  extra?: string;
};
const correct: Group[] = [
  { label: "Active", skills: [amber] },
  { label: "Draft", skills: [blue] },
];

const fixtures: Fixture[] = [
  { name: "correct groups", groups: correct, status: "passed" },
  { name: "correct groups rendered after a delay", groups: correct, status: "passed", delay: 600 },
  {
    name: "correct groups with the Amber name elsewhere on the page",
    groups: correct,
    status: "passed",
    extra: `<p>${amber.title}</p><button>${blue.title}</button>`,
  },
  {
    name: "swapped groups",
    groups: [
      { label: "Active", skills: [blue] },
      { label: "Draft", skills: [amber] },
    ],
    status: "failed",
    error:
      'Skill amber-id "Amber inventory notes" is missing from group Active (observed in Draft)',
  },
  {
    name: "Amber misplaced under Draft while its name is shown outside the tables",
    groups: [
      { label: "Active", skills: [] },
      { label: "Draft", skills: [blue, amber] },
    ],
    status: "failed",
    error:
      'Skill amber-id "Amber inventory notes" is missing from group Active (observed in Draft)',
    extra: `<div role="status"><p>${amber.title}</p><button>${amber.title}</button></div>`,
  },
  {
    name: "Blue omitted with its Draft region missing",
    groups: [{ label: "Active", skills: [amber] }],
    status: "failed",
    error:
      'Expected group Draft is missing; Skill blue-id "Blue inventory notes" was not found in it',
    extra: `<p>${blue.title}</p>`,
  },
  {
    name: "Blue omitted from an empty Draft table",
    groups: [
      { label: "Active", skills: [amber] },
      { label: "Draft", skills: [] },
    ],
    status: "failed",
    error: 'Skill blue-id "Blue inventory notes" is missing from group Draft',
  },
  {
    name: "Blue grouped under Off",
    groups: [
      { label: "Active", skills: [amber] },
      { label: "Off", skills: [blue] },
    ],
    status: "failed",
    error:
      'Expected group Draft is missing; Skill blue-id "Blue inventory notes" was not found in it',
  },
  {
    name: "inventory readback listing the Draft Skill first",
    groups: correct,
    status: "passed",
    inventory: [blue, amber],
  },
  // The independent readback, not the creation response, decides the expected group.
  {
    name: "groups that match a readback which differs from the creation statuses",
    groups: [
      { label: "Active", skills: [blue] },
      { label: "Draft", skills: [amber] },
    ],
    status: "passed",
    inventory: [
      { ...blue, status: "active" },
      { ...amber, status: "draft" },
    ],
  },
  {
    name: "groups that match the creation statuses but not the readback",
    groups: correct,
    status: "failed",
    inventory: [
      { ...blue, status: "active" },
      { ...amber, status: "draft" },
    ],
    error: 'Skill blue-id "Blue inventory notes" is missing from group Active (observed in Draft)',
  },
  {
    name: "a seeded Skill missing from the inventory readback",
    groups: correct,
    status: "failed",
    inventory: [amber],
    error: 'Seeded Skill blue-id "Blue inventory notes" is missing from the inventory readback',
  },
];

const renderTable = (skills: Skill[]) =>
  `<section aria-label="Skills"><table aria-label="Skills"><thead><tr>` +
  ["Skill", "Status", "Applies to", "Changed", "Usage", "Actions"]
    .map((h) => `<th scope="col">${h}</th>`)
    .join("") +
  `</tr></thead><tbody>` +
  skills
    .map(
      (skill) =>
        `<tr><td><a data-testid="kn-skills-name" href="/cockpit/i/inst/skills/${skill.id}">${skill.title}</a>` +
        `<p>Field Notes · v1</p></td><td>${skill.status}</td><td>Both</td><td>now</td><td>No use</td>` +
        `<td><a data-testid="kn-skills-open" aria-label="Open: ${skill.title}" href="/cockpit/i/inst/skills/${skill.id}">Open</a></td></tr>`,
    )
    .join("") +
  `</tbody></table></section>`;

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ args: ["--no-sandbox"] });
});
afterAll(async () => {
  await browser?.close();
});

type Attempt = {
  id: string;
  status: string;
  error?: string;
  actual: {
    groups: Record<string, { id: string | null; title: string | null }[] | null> | null;
    readback: { id: string; title: string; status: string }[];
  };
};

// A failing observation keeps the driver's full 10s render allowance, so the narrow
// viewport repeats only the correct and the swapped pair.
for (const width of [1280, 375]) {
  for (const fixture of width === 1280
    ? fixtures
    : fixtures.filter((f) => ["correct groups", "swapped groups"].includes(f.name))) {
    test(`QA-14470: status case records ${fixture.status} for ${fixture.name} at ${width}px`, async () => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(2000);
      const report: { attempts: Attempt[] } = { attempts: [] };
      const shots: string[] = [];
      try {
        const grouped =
          (fixture.extra ?? "") +
          fixture.groups
            .map(
              (group) =>
                `<section aria-label="${group.label}"><h2><button aria-expanded="true">${group.label} ${group.skills.length}</button></h2>${renderTable(group.skills)}</section>`,
            )
            .join("");
        const list = async () => {
          await page.goto("http://skills.test/cockpit/i/inst/skills");
          await page.setContent(
            `<main data-testid="knowledge-skills"><div data-slot="collection">` +
              `<input type="search" aria-label="Search">` +
              `<div role="radiogroup"><button data-segment="category">Category</button><button data-segment="status">Status</button></div>` +
              `<div id="groups">${renderTable([amber, blue])}</div></div></main>`,
          );
          await page.evaluate(
            ({ html, delay }) => {
              document.querySelector('[data-segment="status"]')!.addEventListener("click", () => {
                setTimeout(() => {
                  document.querySelector("#groups")!.innerHTML = html;
                }, delay);
              });
            },
            { html: grouped, delay: fixture.delay ?? 0 },
          );
        };
        await page.route("http://skills.test/**", (route) =>
          route.fulfill({ contentType: "text/html", body: "<html></html>" }),
        );
        await runInNewContext(
          `(async () => { ${source.slice(goalStart, goalEnd)}\n${source.slice(start, end)} })()`,
          {
            selectedCases: [caseId],
            report,
            page,
            collection: page.locator('[data-slot="collection"]'),
            list,
            shot: async (name: string) => {
              shots.push(name);
            },
            inventory: fixture.inventory ?? [amber, blue],
            a: amber,
            b: blue,
            ui: "fixture",
            assert,
            assertStatusGroups: checks.assertStatusGroups,
            expectedStatusGroups: checks.expectedStatusGroups,
            statusGroupMismatch: checks.statusGroupMismatch,
            URL,
            Date,
            setTimeout,
            Object,
          },
        );
        expect(report.attempts).toHaveLength(1);
        const attempt = report.attempts[0]!;
        expect(attempt.id).toBe(caseId);
        expect({ status: attempt.status, error: attempt.error }).toEqual({
          status: fixture.status,
          error: fixture.error === undefined ? undefined : expect.stringContaining(fixture.error),
        });
        expect(checks.verdictFor([caseId], report.attempts)).toBe(fixture.status);
        expect(attempt.actual.readback).toEqual(
          (fixture.inventory ?? [amber, blue]).map(({ id, title, status }) => ({
            id,
            title,
            status,
          })),
        );
        const inventory = fixture.inventory ?? [amber, blue];
        if (![amber, blue].every((seeded) => inventory.some((read) => read.id === seeded.id))) {
          // Without both seeded Skills in the readback there is no expectation to observe.
          expect(attempt.actual.groups).toBeNull();
          expect(shots).toEqual([]);
        } else {
          // Evidence of the rendered groups is kept with every verdict.
          const observed = Object.fromEntries(
            [
              ...new Set(inventory.map((read) => (read.status === "active" ? "Active" : "Draft"))),
            ].map((label) => {
              const group = fixture.groups.find((g) => g.label === label);
              return [label, group ? group.skills.map(({ id, title }) => ({ id, title })) : null];
            }),
          );
          expect(attempt.actual.groups).toEqual(observed);
          expect(shots).toEqual(["status-group"]);
        }
      } finally {
        await page.close();
      }
    }, 20000);
  }
}
