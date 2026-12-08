import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";

const { decide, goneView } = await import(
  new URL(
    "../exploratory/workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit/decide.mjs",
    import.meta.url,
  ).href
);
const { inboxRows, readOverview, rowByName } = await import(
  new URL("../lib/attention-journey.mjs", import.meta.url).href
);

// Collection rows rendered by InboxPage: title, detail, timestamp and action; no state badge.
function pageFixture(precedingRows = "") {
  const dom = new JSDOM(`<html lang="en"><body>
    <main data-testid="inbox-page"><div data-slot="collection"><section><ul>
    ${precedingRows}
    <li id="search-attention:connector:c-1"><span><button><span title="Vendor">Vendor</span></button>
    <span>The connector “Vendor” needs an update — for 3 days.</span></span><button>Open</button></li>
    </ul></section></div></main>
    <li><span title="Unrelated">Unrelated</span></li></body></html>`);
  return {
    evaluate: async (fn: () => unknown) =>
      runInNewContext(`(${fn.toString()})()`, { document: dom.window.document }),
  };
}

test("bug #1190: shared reader finds connector rows in the Inbox collection", async () => {
  const rows = await inboxRows(pageFixture());
  expect(rows).toHaveLength(1);
  expect(rows[0].name).toBe("Vendor");
  expect(rows[0].hint).toBe("The connector “Vendor” needs an update — for 3 days.");
});

test("bug #1190: same-title approval ahead of a connector cannot hide its gone state", async () => {
  const rows = await inboxRows(
    pageFixture(`<li id="search-attention:approval:a-1">
      <span><button><span title="Vendor">Vendor</span></button>
      <span>Approval needed</span></span><button>Review</button></li>`),
  );
  const row = rowByName(rows, "Vendor");
  expect(row?.testid).toBe("search-attention:connector:c-1");
  expect(goneView(row, "en")).toEqual({
    listed: true,
    reason: true,
    retiring_badge: false,
  });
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
      surface: "inbox",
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
      const current = modelInboxRows.find(
        (candidate: { phase: string; locale: string }) =>
          candidate.phase === phase && candidate.locale === lang,
      );
      Object.assign(row, current);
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

// Run from the cockpit directory so its own TypeScript aliases resolve normally.
function currentInboxRows() {
  const result = Bun.spawnSync(
    [
      process.execPath,
      "-e",
      `
    import { attentionInboxItem } from "./src/features/inbox/model/inbox-items.ts";
    import { item, NOW } from "./src/features/overview/model/overview-model-fixtures.ts";
    import { translate } from "./src/lib/i18n";
    const rows = [];
    for (const phase of ["retiring", "gone"]) {
      for (const locale of ["en", "de"]) {
        const source = item({
          id: "connector:c-1", kind: "connector",
          subject: { kind: "connector", id: "c-1", name: "Vendor" },
          reason: "needs_update", deadline: "2028-03-10T12:00:00Z",
          class: phase === "retiring" ? "decide" : "failing",
          severity: phase === "retiring" ? "notice" : "urgent",
        });
        const view = attentionInboxItem(source, (k, v) => translate(locale, k, v), NOW);
        rows.push({ phase, locale, name: view.title, text: [view.title, view.detail].join("\\n") });
      }
    }
    console.log(JSON.stringify(rows));
  `,
    ],
    { cwd: new URL("../../apps/cockpit", import.meta.url).pathname },
  );
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout.toString());
}

const modelInboxRows = currentInboxRows();
