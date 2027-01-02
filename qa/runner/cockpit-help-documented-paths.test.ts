import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import { settingsNavDe, settingsNavEn } from "../../apps/cockpit/src/lib/i18n/settings-nav.ts";

// Execute the shipped Help goals with real browser locators against the guides and the
// Settings labels of this checkout; only sign-in, Help search and HTTP are substituted.
// The branding guide names Settings › Workspace since 0ec390719, and Usage left the rail
// for Settings in 66e7e17fd.
const source = readFileSync(
  new URL("../exploratory/cockpit-help/cases.mjs", import.meta.url),
  "utf8",
);
const BRANDING = "find-branding-editor-from-documented-settings-path";
const BUDGET = "find-exact-budget-setting-from-help";

function shippedGoal(id: string): string {
  const start = source.search(new RegExp(`  await goal\\(\\w+, '${id}'`));
  const end = source.indexOf("\n  });", start) + "\n  });".length;
  assert.ok(start >= 0 && end > start, `goal ${id} is missing`);
  return source.slice(start, end);
}
const helpersStart = source.indexOf("async function goal(");
const helpersEnd = source.indexOf("\ntry {", helpersStart);
assert.ok(helpersStart >= 0 && helpersEnd > helpersStart);
const helpers = source.slice(helpersStart, helpersEnd);

type Locale = "en" | "de";
type Area = "workspace" | "operations" | "usage";
type Cockpit = {
  brandingEditor: Record<Locale, Area | null>;
  budgetEditor: Area | null;
  budgetLabel: string;
  guide: (text: string) => string;
};
const today: Cockpit = {
  brandingEditor: { en: "workspace", de: "workspace" },
  budgetEditor: "usage",
  budgetLabel: settingsNavEn["settingsNav.usage"],
  guide: (text) => text,
};

const reference = (slug: string, locale: Locale) =>
  readFileSync(
    new URL(`../../apps/engine/src/http/reference/${slug}.${locale}.md`, import.meta.url),
    "utf8",
  );

function renderGuide(slug: string, locale: Locale, cockpit: Cockpit): string {
  const paragraphs = cockpit
    .guide(reference(slug, locale))
    .split("\n")
    .filter((line) => /^\p{L}/u.test(line))
    .map((line) => `<p>${line.replace(/\*\*|`/g, "").replaceAll("<", "&lt;")}</p>`);
  return `<article data-testid="docs-article"><h1>${
    slug === "usage-and-costs" ? "Keep track of usage and costs" : "Branding"
  }</h1>${paragraphs.join("")}</article>`;
}

function renderCockpit(locale: Locale, cockpit: Cockpit, article: string): string {
  const label = locale === "de" ? settingsNavDe : settingsNavEn;
  const entry = (area: Area, text: string) =>
    `<li><a href="/cockpit/settings?area=${area}" data-testid="settings-area-nav-${area}"><span>${text}</span></a></li>`;
  const group = (title: string, items: string) => `<div><h2>${title}</h2><ul>${items}</ul></div>`;
  const panel = (area: Area) =>
    `<section data-testid="settings-area-${area}" hidden><h3>${area}</h3>${
      cockpit.brandingEditor[locale] === area ? '<input data-testid="branding-subtitle">' : ""
    }${
      cockpit.budgetEditor === area
        ? '<button data-testid="us-spend-raise">Raise budget</button><div data-testid="us-spend-choices" hidden>$20 $50 $200 No limit</div>'
        : ""
    }</section>`;
  return `<!doctype html><meta charset="utf-8">
    <a href="/cockpit/settings" data-testid="nav-settings">Settings</a>${article}
    <main data-testid="admin-settings" hidden><nav data-testid="settings-area-nav">${
      group(
        label["settingsNav.group.team"],
        entry("usage", locale === "en" ? cockpit.budgetLabel : label["settingsNav.usage"]),
      ) +
      group(
        label["settingsNav.group.workspace"],
        entry("workspace", label["settingsNav.workspace"]),
      ) +
      group(
        label["settingsNav.group.developers"],
        entry("operations", label["settingsNav.operations"]),
      )
    }</nav>${panel("workspace")}${panel("operations")}${panel("usage")}</main>
    <script>
      const at = id => document.querySelector('[data-testid="' + id + '"]');
      document.addEventListener('click', event => {
        const link = event.target.closest('a');
        if (link) {
          event.preventDefault();
          history.pushState(null, '', link.href);
          document.querySelector('article')?.remove();
          at('admin-settings').hidden = false;
          const area = new URL(link.href).searchParams.get('area');
          for (const panel of document.querySelectorAll('main > section'))
            panel.hidden = panel.dataset.testid !== 'settings-area-' + area;
        }
        if (event.target.closest('[data-testid=us-spend-raise]')) at('us-spend-choices').hidden = false;
      });
    </script>`;
}

// A missing editor is observed by running into the page timeout, once per language.
setDefaultTimeout(30_000);

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({
    executablePath: existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : chromium.executablePath(),
    args: ["--no-sandbox"],
  });
});
afterAll(() => browser?.close());

type Entry = { id: string; status: string; error?: string; actual: Record<string, unknown> };

async function replay(id: string, change: Partial<Cockpit> = {}): Promise<Entry> {
  const cockpit = { ...today, ...change };
  const contexts: BrowserContext[] = [];
  const open = async (locale: Locale) => {
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(3000);
    await page.route("**/*", (route) => {
      const slug = new URL(route.request().url()).pathname.split("/docs/")[1];
      const article = slug ? renderGuide(slug, locale, cockpit) : "";
      return route.fulfill({
        contentType: "text/html",
        body: renderCockpit(locale, cockpit, article),
      });
    });
    return page;
  };
  const report: { goals: Entry[] } = { goals: [] };
  const go = (page: Page, path: string) => page.goto(`http://cockpit.test/cockpit${path}`);
  try {
    await runInNewContext(`(async () => { let goalId; ${helpers}\n${shippedGoal(id)} })()`, {
      assert,
      URL,
      process: {},
      report,
      save: () => {},
      screen: async () => {},
      partial: (page: Page) => {
        const url = new URL(page.url());
        return url.pathname + url.search;
      },
      visible: (page: Page, testId: string) =>
        page.getByTestId(testId).filter({ visible: true }).first(),
      help: async (page: Page) => {
        await go(page, "/docs");
        return { route: "/cockpit/docs" };
      },
      search: async (page: Page, query: string, slug: string) => {
        await go(page, `/docs/${slug}`);
        return { query, heading: await page.getByRole("heading").first().textContent() };
      },
      api: async (path: string) =>
        path === "/v1/tenant/branding" ? { configured: false, revision: 0 } : { limit_usd: 50 },
      english: await open("en"),
      german: await open("de"),
      englishKey: "synthetic",
      germanKey: "synthetic",
    });
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
  const [entry] = report.goals;
  assert.ok(entry);
  return entry;
}

test("bug #1797: the branding goal follows the guide to the editor under Settings › Workspace", async () => {
  const entry = await replay(BRANDING);
  expect(entry.error).toBeUndefined();
  expect(entry.status).toBe("passed");
});

test("bug #1797: an editor that sits under Operations again fails the branding goal", async () => {
  const entry = await replay(BRANDING, {
    brandingEditor: { en: "operations", de: "operations" },
  });
  expect(entry.status).toBe("failed");
  expect(entry.error).toContain("documented Workspace area");
});

test("bug #1797: an editor missing in one language fails the branding goal", async () => {
  for (const brandingEditor of [
    { en: null, de: "workspace" },
    { en: "workspace", de: null },
  ] as const) {
    const entry = await replay(BRANDING, { brandingEditor });
    expect(entry.status).toBe("failed");
    expect(entry.error).toContain("documented Workspace area");
  }
});

test("bug #1797: a guide that names Operations again fails the branding goal", async () => {
  const entry = await replay(BRANDING, {
    guide: (text) =>
      text
        .replace("Under Settings → Workspace,", "Under Settings → Operations,")
        .replace("Arbeitsbereich“, Abschnitt", "Betrieb“, Abschnitt"),
  });
  expect(entry.actual).toMatchObject({
    documented_area: "Betrieb",
    language_control: { documented_area: "Operations" },
  });
  expect(entry.status).toBe("failed");
  expect(entry.error).toContain("documented Workspace area");
});

test("bug #1797: the budget goal reaches the budget through Settings, without a Usage rail entry", async () => {
  const entry = await replay(BUDGET);
  expect(entry.error).toBeUndefined();
  expect(entry.status).toBe("passed");
  expect(entry.actual.working_control).toMatchObject({
    route: "/cockpit/settings?area=usage",
    settings_label: "Usage & budget",
  });
});

test("bug #1797: the budget goal still fails without a Budget area or its editor", async () => {
  const unnamed = await replay(BUDGET, { budgetLabel: "Usage" });
  expect(unnamed.status).not.toBe("passed");
  expect(unnamed.error).toContain("the Budget area was absent");
  const empty = await replay(BUDGET, { budgetEditor: null });
  expect(empty.status).not.toBe("passed");
  expect(empty.error).toContain("us-spend-raise");
});
