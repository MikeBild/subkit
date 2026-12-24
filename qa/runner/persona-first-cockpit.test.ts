import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";

const source = readFileSync(new URL("../personas/journeys.mjs", import.meta.url), "utf8");
const start = source.indexOf(
  "        at(locale + '-navigation');",
  source.indexOf("  async 'first-cockpit'()"),
);
const end = source.indexOf("        prove(", start);
assert.ok(start > 0 && end > start);
const navigation = runInThisContext(
  `(async ({ at, showWorkflows, page, locale, assert }) => { ${source.slice(start, end)} })`,
);

// Replay the shipped navigation step against independent observations of the current UI.
// Since #1703 (5f89c49ac) the Inbox rail item carries the shared inbox count badge,
// so its innerText is the label followed by the count.
async function replay(
  locale: "en" | "de",
  observed: { nav: string; heading: string; fits?: boolean },
) {
  function locator(text: string) {
    return {
      waitFor: async () => {},
      click: async () => {},
      innerText: async () => text,
      getByRole: () => locator(observed.heading),
    };
  }
  await navigation({
    at: () => {},
    showWorkflows: async () => {},
    locale,
    assert,
    page: {
      getByTestId: (id: string) => locator(id === "nav-intake" ? observed.nav : ""),
      waitForURL: async () => {},
      evaluate: async () => observed.fits ?? true,
    },
  });
}

test("bug #1706: the Inbox navigation label passes with the shared count badge", async () => {
  await replay("en", { nav: "Inbox\n1", heading: "Inbox" });
  await replay("de", { nav: "Eingang\n1", heading: "Eingang 1" });
});

test("bug #1706: the Inbox navigation label passes without a count badge", async () => {
  await replay("en", { nav: "Inbox", heading: "Inbox" });
  await replay("de", { nav: "Eingang", heading: "Eingang" });
});

test("bug #1706: a wrong or untranslated navigation label still fails", async () => {
  await expect(replay("en", { nav: "Overview\n1", heading: "Inbox" })).rejects.toThrow();
  await expect(replay("de", { nav: "Inbox\n1", heading: "Eingang" })).rejects.toThrow();
  await expect(replay("en", { nav: "Inbox\nnew", heading: "Inbox" })).rejects.toThrow();
  await expect(replay("en", { nav: "My Inbox\n1", heading: "Inbox" })).rejects.toThrow();
});

test("bug #1706: horizontal overflow still fails the step", async () => {
  await expect(replay("en", { nav: "Inbox\n1", heading: "Inbox", fits: false })).rejects.toThrow();
});
