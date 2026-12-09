import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import { retirementGerman } from "../../apps/cockpit/src/lib/i18n/retirement-test-fixtures";
import {
  // @ts-expect-error Journey verdict is JavaScript.
  caseView,
  // @ts-expect-error Journey verdict is JavaScript.
  PROMISED_VIEW,
} from "../exploratory/workspace-admin-sees-retirement-boundaries-in-cockpit/decide.mjs";
// @ts-expect-error Journey helpers are JavaScript.
import { inboxRows, overviewRows, readOverview } from "../lib/attention-journey.mjs";

test("retirement journey reads the Inbox connector row, not the removed overview", async () => {
  const dom = new JSDOM(
    `<main data-testid="inbox-page"><div data-slot="collection"><li id="collection-attention:connector:c1"><span title="Vendor">Vendor</span><span>Retiring soon.</span><span>Retirement announced</span></li></div></main><div data-testid="attention-item-0">stale</div>`,
  );
  const rows = await inboxRows({
    evaluate: (fn: () => unknown) =>
      runInNewContext(`(${fn.toString()})()`, { document: dom.window.document }),
  });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ name: "Vendor" });
  expect(rows[0].text).toContain("Retiring soon.");
  dom.window.close();
});

for (const [language, sentences, badges] of [
  [
    "en",
    ["Retires on Dec 8, 2026 – update now.", "Unavailable since Dec 8, 2026.", "Retiring soon."],
    ["Retirement announced", "Endpoint gone"],
  ],
  [
    "de",
    [retirementGerman.soonDecember, retirementGerman.pastDecember, retirementGerman.undated],
    [retirementGerman.retiringBadge, retirementGerman.expiredBadge],
  ],
] as const) {
  for (const [index, name] of ["soon", "past", "undated"].entries()) {
    test(`retirement journey requires ${name} sentence and badge in ${language}`, () => {
      const badge = badges[name === "past" ? 1 : 0];
      const check = (text: string) => caseView(name, { text }, language, "2026-12-08T00:00:00Z");
      expect(check(`${sentences[index]}\n${badge}`)).toEqual(PROMISED_VIEW[name]);
      expect(check(badge)).not.toEqual(PROMISED_VIEW[name]);
      expect(check(sentences[index]!)).not.toEqual(PROMISED_VIEW[name]);
    });
  }
}

test("Overview consumers retain row test IDs, links and hints", async () => {
  const dom = new JSDOM(
    '<div data-testid="attention-list"><div data-testid="attention-item-0"><a data-testid="attention-item-0-open">Vendor</a><span data-testid="attention-item-0-text">Update</span></div></div>',
  );
  const rows = await overviewRows({
    evaluate: (fn: () => unknown) =>
      runInNewContext(`(${fn.toString()})()`, { document: dom.window.document }),
  });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    testid: "attention-item-0",
    name: "Vendor",
    hint: "Update",
    sections: ["attention-list"],
  });
  dom.window.close();
});

for (const prefix of ["/cockpit", "/cockpit/i/workspace-123"]) {
  test(`retirement reader opens Inbox from the Chat landing at ${prefix}`, async () => {
    const dom = new JSDOM('<html lang="en"><body></body></html>');
    const visited: string[] = [];
    let closed = false;
    const page = {
      on() {},
      setDefaultTimeout() {},
      async goto(url: string) {
        visited.push(url);
        expect(url).toBe(`http://localhost${prefix}/intake`);
        dom.window.document.body.innerHTML =
          '<main data-testid="inbox-page"><div data-slot="collection"><li id="collection-attention:connector:c1"><span title="Vendor">Vendor</span><span>Retiring soon.</span></li></div></main>';
      },
      getByTestId: () => ({
        waitFor: async () => {
          throw new Error("No setup");
        },
      }),
      evaluate: (fn: () => unknown) =>
        runInNewContext(`(${fn.toString()})()`, { document: dom.window.document }),
    };
    const result = await readOverview({
      browser: {
        newContext: async () => ({
          addCookies: async () => {},
          newPage: async () => page,
          close: async () => {
            closed = true;
          },
        }),
      },
      base: "http://localhost",
      admin: { cockpit: `${prefix}/chat`, cookies: [], report: {} },
      language: "en",
      names: ["Vendor"],
      surface: "inbox",
    });
    expect(visited).toEqual([`http://localhost${prefix}/intake`]);
    expect(result.rows[0]).toMatchObject({
      name: "Vendor",
      testid: "collection-attention:connector:c1",
    });
    expect(result.lang).toBe("en");
    expect(closed).toBe(true);
    dom.window.close();
  });
}
