import { expect, test } from "bun:test";

const { rows } = await import(
  new URL(
    "../exploratory/workspace-admin-sees-one-overview-refresh-per-event-burst/decide.mjs",
    import.meta.url,
  ).href
);

function observed(collected: number) {
  return {
    phases: { burst: { start: 0, end: 1000 }, stream: { start: 1000, end: 6000 } },
    events: [],
    fetches: [],
    before_count: collected,
    badge: Array.from({ length: 121 }, (_, i) => ({ t: i * 50, v: collected })),
    final: { badge: collected, list: collected ? ["Connector", "Collected"] : ["Connector"] },
    readback: {
      count: collected ? 2 : 1,
      names: collected ? ["Connector", "Collected"] : ["Connector"],
      items: [
        { reason: "needs_update", counts: { intake: 99 } },
        ...(collected ? [{ reason: "intake_collected", counts: { intake: collected } }] : []),
      ],
    },
  };
}

for (const count of [0, 1, 3]) {
  test(`bug #1353: connector bursts preserve the collected-only rail count ${count}`, () => {
    for (const [id, expected, actual] of rows(observed(count))) {
      if (/^AC-4 (F-1|R-1)/.test(id)) expect(actual).toEqual(expected);
    }
  });
}

test("bug #1353: complete list readback still rejects a missing connector", () => {
  const value = observed(1);
  value.final.list = ["Collected"];
  const [, expected, actual] = rows(value).find(([id]: [string]) => id.startsWith("AC-4 R-1"));
  expect(actual).not.toEqual(expected);
});

test("bug #1353: a total-attention rail count remains a failure", () => {
  const value = observed(1);
  value.final.badge = 2;
  const [, expected, actual] = rows(value).find(([id]: [string]) => id.startsWith("AC-4 R-1"));
  expect(actual).not.toEqual(expected);
});

const { renderedOverviewCount, overviewRows, overviewLoaded, inboxPath } = await import(
  new URL(
    "../exploratory/workspace-admin-sees-one-overview-refresh-per-event-burst/inbox.mjs",
    import.meta.url,
  ).href
);
const { JSDOM } = await import("jsdom");
const { runInNewContext } = await import("node:vm");

for (const count of [0, 3]) {
  test(`burst reader reads the visible Inbox rail at ${count} and every attention row`, async () => {
    const dom =
      new JSDOM(`<nav data-testid="nav-intake">Inbox${count ? `<span data-testid="nav-intake-count">${count}</span>` : ""}</nav>
      <main data-testid="inbox-page"><div data-slot="collection"><ul>
      <li id="search-attention:connector:c"><span title="Connector">Connector</span></li>
      <li id="search-clip:i"><span title="Collected">Collected</span></li>
      <li id="search-clips:group.example.test"><span title="group.example.test · 2 clips">Group</span></li></ul></div></main>`);
    Object.defineProperty(dom.window.HTMLElement.prototype, "checkVisibility", {
      value() {
        return true;
      },
    });
    Object.defineProperty(dom.window.HTMLElement.prototype, "innerText", {
      get() {
        return this.textContent;
      },
    });
    const evaluate = (fn: () => unknown) =>
      runInNewContext(`(${fn.toString()})()`, { document: dom.window.document });
    expect(evaluate(renderedOverviewCount)).toBe(count);
    expect(await overviewRows({ evaluate })).toEqual([
      { name: "Connector" },
      { name: "Collected" },
      { name: "group.example.test · 2 clips" },
    ]);
    dom.window.close();
  });
}

test("burst reader opens Inbox within the signed-in instance", () => {
  expect(inboxPath("/cockpit/i/local/chat")).toBe("/cockpit/i/local/intake");
  expect(inboxPath("/cockpit/chat")).toBe("/cockpit/intake");
});

test("burst reader observes the shipped always-visible rail without a retired sidebar toggle", async () => {
  const { openOverviewNavigation } = await import(
    new URL(
      "../exploratory/workspace-admin-sees-one-overview-refresh-per-event-burst/inbox.mjs",
      import.meta.url,
    ).href
  );
  const restore = await openOverviewNavigation({
    getByTestId: (id: string) => {
      expect(id).toBe("nav-intake");
      return { waitFor: async () => {} };
    },
  });
  await restore();
});

test("burst reader distinguishes initial loading from settled empty", async () => {
  const dom = new JSDOM(
    '<main data-testid="inbox-page"><div data-slot="collection"><section data-slot="collection-skeleton" aria-busy="true"><ul><li>Loading</li></ul></section></div></main>',
  );
  const evaluate = (fn: () => unknown) =>
    runInNewContext(`(${fn.toString()})()`, { document: dom.window.document });
  expect(await overviewLoaded({ evaluate })).toBe(false);
  expect(await overviewRows({ evaluate })).toEqual([]);
  dom.window.document.querySelector("section")!.remove();
  expect(await overviewLoaded({ evaluate })).toBe(true);
  expect(await overviewRows({ evaluate })).toEqual([]);
  dom.window.close();
});

test("mixed readback derives visible clips and groups independently from both APIs", async () => {
  const { expectedInboxNames } = await import(
    new URL(
      "../exploratory/workspace-admin-sees-one-overview-refresh-per-event-burst/inbox.mjs",
      import.meta.url,
    ).href
  );
  const clip = (id: string, title: string, state: string, url?: string, category = "notes") => ({
    id,
    title,
    state,
    category,
    original_snapshot: { source_url: url },
  });
  expect(
    expectedInboxNames(
      [
        { id: "connector:c", subject: { name: "Connector" }, reason: "needs_update" },
        { id: "intake", reason: "intake_collected" },
      ],
      [
        clip("a", "Single note", "collected"),
        clip("b", "First", "collected", "https://www.group.example.test/a"),
        clip("c", "Second", "reviewing", "https://group.example.test/b"),
        clip("d", "Discarded", "discarded", "https://group.example.test/c"),
        clip("e", "Support", "collected", "https://group.example.test/d", "support"),
      ],
    ),
  ).toEqual(["Connector", "Single note", "Support", "group.example.test · 2 clips"]);
});
