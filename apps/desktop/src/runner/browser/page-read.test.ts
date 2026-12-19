import { describe, expect, test } from "bun:test";
import { command, live, ok, outputOf, setup } from "./actions.fixture.ts";
import {
  explainFailure,
  openedTab,
  PAGE_PROBE_SCRIPT,
  type PageProbe,
  pageBlock,
  pageProbe,
  settledPage,
  tabIds,
} from "./page-read.ts";

const READY: PageProbe = { ready: "complete", status: 200, check: false, text: 5000 };
const SHOP = "https://shop.example.com/";

function settle(texts: readonly string[], before: string | null, unchanged_tries: number) {
  let reads = 0;
  return settledPage({
    before,
    unchanged_tries,
    probe: async () => READY,
    snapshot: async () => ({ snapshot: texts[Math.min(reads++, texts.length - 1)] }),
    pause: async () => {},
  }).then((page) => ({ page, reads }));
}

describe("waiting for a quiet page", () => {
  test("returns once two reads agree", async () => {
    const { page, reads } = await settle(["a", "b", "c", "c"], null, 2);
    expect(page?.snapshot).toEqual({ snapshot: "c" });
    expect(reads).toBe(4);
  });

  test("gives a slow reaction time before it calls the page unchanged", async () => {
    const slow = await settle(["old", "old", "old", "new", "new"], "old", 8);
    expect(slow.page?.snapshot).toEqual({ snapshot: "new" });
    expect((await settle(["old"], "old", 8)).reads).toBe(8);
  });

  test("a page that never rests ends with its latest state", async () => {
    const { page, reads } = await settle(
      Array.from({ length: 40 }, (_, i) => `tick ${i}`),
      null,
      2,
    );
    expect(reads).toBe(16);
    expect(page?.snapshot).toEqual({ snapshot: "tick 15" });
  });
});

describe("what keeps SubKit from reading", () => {
  test("checks, rate limits and refusals are told apart from real pages", () => {
    expect(pageBlock(null)).toBeNull();
    expect(pageBlock(READY)).toBeNull();
    expect(pageBlock({ ...READY, status: 429 })).toBe("rate_limited");
    expect(pageBlock({ ...READY, status: 403, text: 40 })).toBe("access_denied");
    expect(pageBlock({ ...READY, status: 403 })).toBeNull();
    expect(pageBlock({ ...READY, check: true })).toBeNull();
    expect(pageBlock({ ...READY, check: true, text: 80 })).toBe("captcha");
    expect(pageProbe({ result: JSON.stringify(READY) })).toEqual(READY);
    for (const broken of [null, {}, { result: "x" }, { result: "{}" }])
      expect(pageProbe(broken)).toBeNull();
  });

  test("failures get a plain reason without page text", () => {
    const of = (error: string, code = "browser_action") =>
      explainFailure({ ok: false, code, error }).code;
    expect(of("Unknown ref: e4")).toBe("element_gone");
    expect(of("Element is covered by <div>Hello</div>")).toBe("element_covered");
    expect(of("Navigation failed: net::ERR_CONNECTION_REFUSED")).toBe("site_unreachable");
    expect(of("Operation timed out")).toBe("browser_timeout");
    expect(of("whatever", "outcome_unknown")).toBe("outcome_unknown");
    expect(explainFailure({ ok: false, code: "browser_action", error: "Hello Anna" })).toEqual({
      code: "browser_action",
      detail: "The browser action failed.",
    });
  });
});

describe("steps return the page", () => {
  test("a click brings the new page, its address and a new tab", async () => {
    const page = { url: SHOP, title: "Shop" };
    let tabs = [{ tabId: "t1" }];
    let text = '- link "Offer" [ref=e1]';
    const { adapter, steps } = setup(page, {
      extra: {
        agent_browser_snapshot: () => ok({ snapshot: text, refs: {} }),
        agent_browser_tab_list: () => ok({ tabs }),
        agent_browser_click: () => {
          tabs = [...tabs, { tabId: "t2" }];
          page.url = `${SHOP}offer`;
          page.title = "Offer";
          text = '- button "Buy" [ref=e9]';
          return ok({});
        },
      },
    });
    const output = outputOf(
      await adapter.execute(command("browser.press", { action: "click", ref: "e1" }), live()),
    );
    expect(output).toMatchObject({
      url: `${SHOP}offer`,
      title: "Offer",
      new_tab: true,
      snapshot: { snapshot: '- button "Buy" [ref=e9]' },
    });
    expect(JSON.stringify(steps)).not.toContain("Offer");
    expect(openedTab(null, tabIds({ tabs }))).toBe(false);
    expect(tabIds("junk")).toBeNull();
  });

  test("a blocked page is named and an unreadable page keeps the step done", async () => {
    const blocked = setup(
      { url: SHOP, title: "" },
      {
        extra: {
          agent_browser_eval: (args) =>
            ok({
              result:
                args.script === PAGE_PROBE_SCRIPT
                  ? JSON.stringify({ ...READY, status: 403, text: 10 })
                  : "{}",
            }),
        },
      },
    );
    expect(
      outputOf(await blocked.adapter.execute(command("browser.open", { url: SHOP }), live())),
    ).toMatchObject({ blocked: "access_denied" });
    const unreadable = setup(
      { url: SHOP, title: "" },
      {
        extra: {
          agent_browser_snapshot: () =>
            Promise.resolve({ ok: false, code: "browser_unreadable", error: "x" }),
        },
      },
    );
    const output = outputOf(
      await unreadable.adapter.execute(command("browser.open", { url: SHOP }), live()),
    );
    expect(output.origin).toBe("https://shop.example.com");
    expect(output.snapshot).toBeUndefined();
  });

  test("an open without an answer counts only when the page is there", async () => {
    const answer = (reached: string) => {
      const page = { url: "about:blank", title: "" };
      return setup(page, {
        extra: {
          agent_browser_open: () => {
            page.url = reached;
            return Promise.resolve({ ok: false, code: "outcome_unknown", error: "no answer" });
          },
        },
      }).adapter.execute(command("browser.open", { url: `${SHOP}a` }), live());
    };
    expect((await answer(`${SHOP}a`)).status).toBe("done");
    expect(await answer("about:blank")).toMatchObject({
      status: "failed",
      code: "outcome_unknown",
    });
  });
});
