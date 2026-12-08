import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";

const { decide } = await import(
  new URL(
    "../exploratory/workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit/decide.mjs",
    import.meta.url,
  ).href
);
const { overviewRows, readOverview } = await import(
  new URL("../lib/attention-journey.mjs", import.meta.url).href
);

// Collection rows rendered by InboxPage: title, detail, timestamp and action; no state badge.
function pageFixture() {
  const dom = new JSDOM(`<html lang="en"><body>
    <main data-testid="inbox-page"><div data-slot="collection"><section><ul>
    <li id="search-attention:connector:c-1"><span><button><span title="Vendor">Vendor</span></button>
    <span>Endpoint retires on Mar 10, 2028</span></span><button>Open</button></li>
    </ul></section></div></main>
    <li><span title="Unrelated">Unrelated</span></li></body></html>`);
  return {
    evaluate: async (fn: () => unknown) =>
      runInNewContext(`(${fn.toString()})()`, { document: dom.window.document }),
  };
}

test("bug #1190: shared reader finds connector rows in the Inbox collection", async () => {
  const rows = await overviewRows(pageFixture());
  expect(rows).toHaveLength(1);
  expect(rows[0].name).toBe("Vendor");
  expect(rows[0].hint).toBe("Endpoint retires on Mar 10, 2028");
});

for (const cockpit of ["/cockpit", "/cockpit/i/local/chat"]) {
  test(`bug #1190: opens Inbox from session landing ${cockpit}`, async () => {
    let target = "";
    const page = {
      ...pageFixture(),
      on() {},
      setDefaultTimeout() {},
      goto: async (url: string) => {
        target = url;
        expect(url).toBe(
          `http://localhost${cockpit.startsWith("/cockpit/i/") ? "/cockpit/i/local" : "/cockpit"}/intake`,
        );
      },
      getByTestId: () => ({
        waitFor: async () => {
          throw new Error("no setup wizard");
        },
      }),
    };
    const context = {
      addCookies: async () => {},
      newPage: async () => page,
      close: async () => {},
    };
    const seen = await readOverview({
      browser: { newContext: async () => context },
      base: "http://localhost",
      admin: { cockpit, cookies: [], report: {} },
      language: "en",
      names: ["Vendor"],
    });
    expect(target).toEndWith("/intake");
    expect(seen.rows[0].name).toBe("Vendor");
  });
}

function observed() {
  const value = JSON.parse(
    readFileSync(
      new URL(
        "../exploratory/workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit/fixtures/observed-v13.4.0.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ).observed;
  for (const phase of ["retiring", "gone"]) {
    for (const lang of ["en", "de"]) {
      const row = value.cockpit[phase][lang];
      row.text = row.hint;
    }
  }
  return value;
}

test("bug #1190: Inbox sentences pass without removed overview badges", () => {
  expect(decide(observed()).status).toBe("passed");
});

for (const phase of ["retiring", "gone"]) {
  for (const lang of ["en", "de"]) {
    test(`Inbox verdict still rejects missing ${phase} sentence in ${lang}`, () => {
      const value = observed();
      value.cockpit[phase][lang].text = "";
      expect(decide(value).status).toBe("failed");
    });
  }
}

test("Inbox verdict still rejects a 404 classified as endpoint_removed", () => {
  const value = observed();
  value.missing.readback.health_error_code = "endpoint_removed";
  expect(decide(value).deviation.row).toContain("N-1");
});
