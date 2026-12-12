import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";

const source = readFileSync(
  new URL("../exploratory/cockpit-language-name-controls/journey.mjs", import.meta.url),
  "utf8",
);
const start = source.indexOf("  await goal('cockpit-browser-language-survives-reload'");
const end = source.indexOf("  await goal(", start + 1);
assert.ok(start >= 0 && end > start);
const journey = source.slice(start, end);

// Replay the real assertion against the icon-only header contract (TARGET.md Header).
async function replay(
  persist = true,
  workspaceAfter = "en",
  documentAfter = "de",
  documentBefore = "en",
) {
  let reloaded = false;
  let selected = false;
  const row: { actual?: unknown } = {};
  const nav = {
    innerText: async () => "",
    getAttribute: async (name: string) => {
      assert.equal(name, "aria-label");
      return reloaded && persist ? "Einstellungen" : "Settings";
    },
    waitFor: async () => {},
    screenshot: async () => {},
  };
  const page = {
    evaluate: async (read: () => string) =>
      runInThisContext(`(document => (${read.toString()})())`)({
        documentElement: { lang: reloaded ? documentAfter : documentBefore },
      }),
    getByTestId: (id: string) => {
      if (id === "nav-settings") return nav;
      if (id === "account-menu-trigger") return { click: async () => {} };
      if (id === "account-language-menu") return { hover: async () => {} };
      assert.equal(id, "account-language-de");
      return {
        click: async () => {
          selected = true;
        },
      };
    },
    reload: async () => {
      assert.ok(selected);
      reloaded = true;
    },
  };
  await runInThisContext(
    `(async ({ assert, page, goal, getTenant, browserResponse, out }) => { ${journey} })`,
  )({
    assert,
    page,
    goal: async (_id: string, _expected: string, check: (row: object) => Promise<void>) =>
      check(row),
    getTenant: async () => ({ language: reloaded ? workspaceAfter : "en" }),
    browserResponse: async () => {},
    out: "/unused",
  });
  return row.actual;
}

test("bug #1099: browser language reads the icon-only settings accessible name after reload", async () => {
  expect(await replay()).toEqual({
    prior: "Settings",
    rendered: "Einstellungen",
    before: "en",
    after: "en",
    documentBefore: "en",
    documentAfter: "de",
  });
});

test("browser language journey rejects a language that does not survive reload", async () => {
  await expect(replay(false)).rejects.toThrow();
});

test("browser language journey rejects a changed workspace language", async () => {
  await expect(replay(true, "de")).rejects.toThrow();
});

test("bug #1099: browser language journey rejects an English document with a German gear label", async () => {
  await expect(replay(true, "en", "en")).rejects.toThrow();
});

test("browser language journey requires an English document before selection", async () => {
  await expect(replay(true, "en", "de", "de")).rejects.toThrow();
});
