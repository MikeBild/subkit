import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(
  new URL("../exploratory/cockpit-auto-language-and-timezone-empty/journey.mjs", import.meta.url),
  "utf8",
);
const start = source.indexOf("  await goal('cockpit-auto-language-restores-browser-locale'");
const end = source.indexOf("\n  });", start) + "\n  });".length;
assert.ok(start >= 0 && end > start);
const shippedGoal = source.slice(start, end);

type Snapshot = { label: string | null; lang: string; browser: string; stored: string | null };
const explicit: Snapshot = { label: "Einstellungen", lang: "de", browser: "en-US", stored: "de" };
const automatic: Snapshot = { label: "Settings", lang: "en", browser: "en-US", stored: null };

async function replay(
  overrides: {
    explicit?: Partial<Snapshot>;
    automatic?: Partial<Snapshot>;
    reopened?: Partial<Snapshot>;
    tenantAfter?: string;
  } = {},
) {
  const snapshots = [
    { ...explicit, ...overrides.explicit },
    { ...automatic, ...overrides.automatic },
    { ...automatic, ...overrides.reopened },
  ];
  const document = { documentElement: { lang: "" } };
  const navigator = { language: "en-US" };
  let current = snapshots[0]!;
  let tenantReads = 0;
  const nav = {
    evaluate: async (read: (el: object) => unknown) => {
      current = snapshots.shift()!;
      document.documentElement.lang = current.lang;
      navigator.language = current.browser;
      return read({
        innerText: "",
        getAttribute: (name: string) => (name === "aria-label" ? current.label : null),
      });
    },
    screenshot: async () => {},
  };
  await runInNewContext(`(async () => { ${shippedGoal} })()`, {
    assert,
    document,
    navigator,
    localStorage: {
      getItem: (key: string) => {
        assert.equal(key, "sk-cockpit-locale");
        return current.stored;
      },
    },
    out: "/fixture",
    page: {
      getByTestId: (id: string) => {
        if (id === "nav-settings") return nav;
        assert.ok(
          [
            "account-menu-trigger",
            "account-language-menu",
            "account-language-de",
            "account-language-auto",
          ].includes(id),
        );
        return { click: async () => {}, hover: async () => {} };
      },
      reload: async () => ({}),
    },
    editor: { waitFor: async () => {} },
    browserResponse: async () => {},
    getTenant: async () => ({
      language: tenantReads++ === 0 ? "en" : (overrides.tenantAfter ?? "en"),
    }),
    goal: async (_id: string, _expected: string, check: (row: object) => Promise<void>) =>
      check({}),
  });
}

test("bug #1098: automatic language accepts translated accessible names on icon-only Settings", async () => {
  await replay();
});

for (const [name, overrides] of [
  ["explicit label not translated", { explicit: { label: "Settings" } }],
  ["automatic label not translated", { automatic: { label: "Einstellungen" } }],
  ["accessible name missing", { automatic: { label: null } }],
  ["explicit override not saved", { explicit: { stored: null } }],
  ["automatic override not cleared", { automatic: { stored: "de" } }],
  ["wrong browser locale", { automatic: { browser: "de-DE" } }],
  ["label changes on reload", { reopened: { label: "Einstellungen" } }],
  ["language changes on reload", { reopened: { lang: "de" } }],
  ["override returns on reload", { reopened: { stored: "de" } }],
  ["tenant language changes", { tenantAfter: "de" }],
] as const) {
  test(`automatic language journey rejects ${name}`, async () => {
    await expect(replay(overrides)).rejects.toThrow();
  });
}
