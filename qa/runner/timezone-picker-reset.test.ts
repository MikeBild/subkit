import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(
  new URL("../exploratory/cockpit-appearance-and-picker-reset/journey.mjs", import.meta.url),
  "utf8",
);
const start = source.indexOf("  await goal('cockpit-timezone-picker-reopens-with-fresh-search'");
const end = source.indexOf("\n  });", start) + "\n  });".length;
assert.ok(start >= 0 && end > start);
const shippedGoal = source.slice(start, end);

type Observation = {
  before: string | null;
  after: string | null;
  browser: string;
  checked: string | null;
  initial: number;
  filtered: number;
  final: number;
  query: string;
  label: string;
  finalLabel: string;
};

async function replay(overrides: Partial<Observation> = {}) {
  const actual: Observation = {
    before: null,
    after: null,
    browser: "UTC",
    checked: "UTC",
    initial: 419,
    filtered: 1,
    final: 419,
    query: "",
    label: "UTC",
    finalLabel: "UTC",
    ...overrides,
  };
  const counts = [actual.initial, actual.filtered, actual.final];
  const labels = [actual.label, actual.finalLabel];
  const tenants = [actual.before, actual.after];
  const waitFor = async () => {};
  const options = {
    first: () => ({ waitFor }),
    count: async () => counts.shift(),
    locator: (selector: string) => {
      assert.equal(selector, 'xpath=self::*[@data-checked="true"]');
      return {
        getAttribute: async (name: string) => {
          assert.equal(name, "data-zone");
          return actual.checked;
        },
      };
    },
  };
  await runInNewContext(`(async () => { ${shippedGoal} })()`, {
    assert,
    Intl: { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: actual.browser }) }) },
    out: "/fixture",
    page: {
      evaluate: async (read: () => unknown) => read(),
      getByTestId: (id: string) => {
        switch (id) {
          case "settings-workspace-timezone":
            return { click: async () => {}, innerText: async () => labels.shift() };
          case "settings-workspace-timezone-search":
            return {
              fill: async () => {},
              press: async () => {},
              waitFor,
              inputValue: async () => actual.query,
            };
          case "settings-workspace-timezone-option":
            return options;
          case "settings-workspace-timezone-list":
            return { screenshot: async () => {} };
          default:
            throw new Error(`Unexpected selector: ${id}`);
        }
      },
      locator: (selector: string) => {
        assert.equal(selector, '[data-zone="America/New_York"]');
        return { waitFor };
      },
    },
    getTenant: async () => ({ timezone: tenants.shift() }),
    goal: async (_id: string, _expected: string, check: (row: object) => Promise<void>) =>
      check({}),
  });
}

test("bug #1187: unset timezone accepts browser UTC without writing storage", async () => {
  await replay();
});
test("unset timezone accepts a non-UTC browser zone", async () => {
  await replay({
    browser: "Asia/Tokyo",
    checked: "Asia/Tokyo",
    label: "Tokyo",
    finalLabel: "Tokyo",
  });
});
test("saved non-UTC timezone takes precedence over the browser zone", async () => {
  await replay({
    before: "Europe/Berlin",
    after: "Europe/Berlin",
    checked: "Europe/Berlin",
    label: "Berlin",
    finalLabel: "Berlin",
  });
});

for (const [name, overrides] of [
  ["wrong fallback zone", { checked: "Europe/Berlin" }],
  ["browser zone replacing saved zone", { before: "Europe/Berlin", after: "Europe/Berlin" }],
  ["persisting the fallback on dismiss", { after: "UTC" }],
  ["clearing a saved zone", { before: "Europe/Berlin", checked: "Europe/Berlin" }],
  ["missing selected zone", { checked: null }],
  ["search remaining on reopen", { query: "NEW YORK" }],
  ["options remaining filtered", { final: 1 }],
  ["filter not narrowing options", { filtered: 419 }],
  ["empty initial list", { initial: 0, final: 0 }],
  ["label changing on dismiss", { finalLabel: "Tokyo" }],
] as const) {
  test(`timezone reset journey rejects ${name}`, async () => {
    await expect(replay(overrides)).rejects.toThrow();
  });
}
