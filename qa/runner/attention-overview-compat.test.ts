import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";

const { overviewRows, readOverview } = await import(
  new URL("../lib/attention-journey.mjs", import.meta.url).href
);

function overviewFixture() {
  const dom = new JSDOM(`<html lang="en"><body>
    <section data-testid="needs-you">
      <div data-testid="attention-item-0">
        <button data-testid="attention-item-0-open">Vendor</button>
        <span data-testid="attention-item-0-text">Endpoint retires tomorrow</span>
        <button data-testid="attention-item-0-snooze">Snooze</button>
      </div>
    </section>
    <main data-testid="inbox-page"><div data-slot="collection">
      <li id="search-attention:connector:c-2"><button><span title="Other">Other</span></button></li>
    </div></main>
  </body></html>`);
  return {
    evaluate: async (fn: () => unknown) =>
      runInNewContext(`(${fn.toString()})()`, { document: dom.window.document }),
  };
}

test("bug #1190: Overview callers retain row identities used by snooze controls", async () => {
  const rows = await overviewRows(overviewFixture());
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    testid: "attention-item-0",
    name: "Vendor",
    hint: "Endpoint retires tomorrow",
    sections: ["needs-you"],
    attributes: { "data-testid": "attention-item-0" },
  });
});

for (const cockpit of ["/cockpit", "/cockpit/i/local/chat"]) {
  test(`bug #1190: default reader preserves session landing ${cockpit}`, async () => {
    let closed = false;
    const page = {
      ...overviewFixture(),
      on() {},
      setDefaultTimeout() {},
      goto: async (url: string) => {
        expect(url).toBe("http://localhost" + cockpit);
      },
      getByTestId: () => ({
        waitFor: async () => {
          throw new Error("no setup wizard");
        },
      }),
    };
    const seen = await readOverview({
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
      admin: { cockpit, cookies: [], report: {} },
      language: "en",
      names: ["Vendor"],
    });
    expect(seen.lang).toBe("en");
    expect(seen.rows[0].name).toBe("Vendor");
    expect(closed).toBe(true);
  });
}
