import { describe, expect, test } from "bun:test";
import type { AgentBrowserClient, AgentBrowserResult } from "./agent-browser.ts";
import { createProfileTabs, MAX_CHAT_TABS, sameUpTo, TABS_RECHECK_MS } from "./tabs.ts";

interface FakeTab {
  tabId: string;
  targetId: string;
  url: string;
  page: string;
}

function fakeBrowser() {
  let count = 0;
  let tabs: FakeTab[] = [];
  let active = "";
  const log: string[] = [];
  const before: { run: ((tool: string) => void) | null } = { run: null };
  const add = (url = "about:blank") => {
    count += 1;
    const tab = { tabId: `t${count}`, targetId: `T${count}`, url, page: "" };
    tabs.push(tab);
    active = tab.targetId;
    return tab;
  };
  const current = () => {
    const tab = tabs.find((entry) => entry.targetId === active);
    if (!tab) throw new Error("no tab");
    return tab;
  };
  const answers: Record<string, (args: Record<string, unknown>) => unknown> = {
    agent_browser_tab_list: () => ({
      tabs: tabs.map(({ page: _page, ...tab }) => ({ ...tab, active: tab.targetId === active })),
    }),
    agent_browser_tab_new: () => add(),
    agent_browser_tab_switch: ({ tab }) => {
      active = tabs.find((entry) => entry.tabId === tab)?.targetId ?? active;
      return {};
    },
    agent_browser_tab_close: ({ tab }) => {
      tabs = tabs.filter((entry) => entry.tabId !== tab);
      if (!tabs.some((entry) => entry.targetId === active)) active = tabs[0]?.targetId ?? "";
      return {};
    },
    agent_browser_open: ({ url }) => {
      current().url = String(url);
      current().page = `- link "${url}" [ref=e1]\n- button "Buy" [ref=e2]`;
      return { url };
    },
    agent_browser_snapshot: () => ({ snapshot: current().page }),
    agent_browser_get_url: () => ({ url: current().url }),
    agent_browser_click: () => ({ on: current().url }),
  };
  const client: AgentBrowserClient = {
    async call(tool, args): Promise<AgentBrowserResult> {
      before.run?.(tool);
      if (tabs.length === 0) add();
      log.push(tool.replace("agent_browser_", ""));
      const answer = answers[tool];
      return answer
        ? { ok: true, data: answer(args) }
        : { ok: false, code: "unknown_tool", error: tool };
    },
  };
  return {
    client,
    log,
    before,
    popup: (url: string) => add(url),
    closeTab(target: string) {
      tabs = tabs.filter((entry) => entry.targetId !== target);
      active = tabs.at(-1)?.targetId ?? "";
    },
    restart() {
      tabs = [];
      active = "";
    },
    change: (page: string) => {
      current().page = page;
    },
    tabs: () => tabs,
  };
}

function setup() {
  const browser = fakeBrowser();
  const clock = { now: 1_000_000 };
  const tabs = createProfileTabs(browser.client, () => clock.now);
  const signal = new AbortController().signal;
  const call = (chat: string, tool: string, args: Record<string, unknown> = {}) =>
    tabs.client(chat).call(`agent_browser_${tool}`, args, signal);
  const visit = async (chat: string, url: string) => {
    await call(chat, "open", { url });
    await call(chat, "snapshot");
  };
  return { browser, clock, tabs, call, visit, signal };
}

const A = "https://a.example/";
const B = "https://b.example/";

describe("tabs of one profile", () => {
  test("the first chat uses the empty tab and is not slowed down afterwards", async () => {
    const { browser, call, visit } = setup();
    await visit("ca", A);
    await call("ca", "click", { selector: "@e2" });
    expect(browser.log).toEqual(["tab_list", "open", "snapshot", "click"]);
  });

  test("every chat keeps its own page", async () => {
    const { browser, call, visit } = setup();
    await visit("ca", A);
    await visit("cb", B);
    expect(browser.tabs().map((tab) => tab.url)).toEqual([A, B]);
    expect(await call("ca", "click", { selector: "@e2" })).toEqual({ ok: true, data: { on: A } });
    expect(await call("cb", "get_url")).toEqual({ ok: true, data: { url: B } });
  });

  test("a reference of a page that changed meanwhile clicks nothing", async () => {
    const { browser, call, visit } = setup();
    await visit("ca", A);
    browser.change('- link "new" [ref=e1]\n- button "Pay now" [ref=e2]');
    await visit("cb", B);
    browser.log.length = 0;
    expect(await call("ca", "click", { selector: "@e2" })).toMatchObject({ code: "page_changed" });
    expect(browser.log).not.toContain("click");
    await call("ca", "snapshot");
    expect((await call("ca", "click", { selector: "@e2" })).ok).toBe(true);
  });

  test("a pop-up belongs to the chat that opened it, and its end does not lead elsewhere", async () => {
    const { browser, call, visit } = setup();
    await visit("cb", B);
    await visit("ca", A);
    await call("ca", "click", { selector: "@e2" });
    const popup = browser.popup("https://login.example/");
    expect(await call("ca", "get_url")).toMatchObject({ data: { url: "https://login.example/" } });
    browser.closeTab(popup.targetId);
    await browser.client.call("agent_browser_tab_switch", { tab: "t1" }, AbortSignal.abort());
    expect(await call("ca", "get_url")).toMatchObject({ data: { url: A } });
  });

  test("a pop-up that closes during a read never shows the page of another chat", async () => {
    const { browser, call, visit } = setup();
    await visit("cb", B);
    await visit("ca", A);
    await call("ca", "click", { selector: "@e2" });
    const popup = browser.popup("https://login.example/");
    await call("ca", "get_url");
    let done = false;
    browser.before.run = (tool) => {
      if (tool !== "agent_browser_get_url" || done) return;
      done = true;
      browser.closeTab(popup.targetId);
      void browser.client.call("agent_browser_tab_switch", { tab: "t1" }, AbortSignal.abort());
    };
    expect(await call("ca", "get_url")).toMatchObject({ data: { url: A } });
  });

  test("a browser that was closed meanwhile gets the last address again", async () => {
    const { browser, clock, call, visit } = setup();
    await visit("ca", A);
    browser.restart();
    clock.now += TABS_RECHECK_MS;
    expect(await call("ca", "click", { selector: "@e2" })).toMatchObject({ code: "page_changed" });
    expect(await call("ca", "get_url")).toEqual({ ok: true, data: { url: A } });
  });

  test("a new address is opened directly, without loading the last one", async () => {
    const { browser, tabs, visit } = setup();
    await visit("ca", A);
    browser.restart();
    tabs.closed();
    browser.log.length = 0;
    await visit("ca", B);
    expect(browser.log).toEqual(["tab_list", "open", "snapshot"]);
  });

  test("stopping one chat closes its tabs only", async () => {
    const { browser, tabs, call, visit, signal } = setup();
    await visit("ca", A);
    await visit("cb", B);
    expect(await tabs.end("cb", signal)).toBe(true);
    expect(browser.tabs().map((tab) => tab.url)).toEqual([A]);
    expect(await call("ca", "get_url")).toMatchObject({ data: { url: A } });
    expect(await tabs.end("ca", signal)).toBe(false);
  });

  test("a tab that does not close in time ends the browser", async () => {
    const { browser, tabs, visit, signal } = setup();
    await visit("ca", A);
    await visit("cb", B);
    const inner = browser.client.call;
    browser.client.call = (tool, args, at) =>
      tool === "agent_browser_tab_close"
        ? Promise.resolve({ ok: false, code: "stopped", error: "late" })
        : inner(tool, args, at);
    expect(await tabs.end("cb", signal)).toBe(false);
  });

  test("the oldest tab gives way and returns with its address", async () => {
    const { browser, clock, call, visit } = setup();
    for (let chat = 0; chat <= MAX_CHAT_TABS; chat += 1) {
      clock.now += 1;
      await visit(`c${chat}`, `https://shop${chat}.example/`);
    }
    expect(browser.tabs()).toHaveLength(MAX_CHAT_TABS);
    expect(browser.tabs().some((tab) => tab.url === "https://shop0.example/")).toBe(false);
    expect(await call("c0", "get_url")).toMatchObject({ data: { url: "https://shop0.example/" } });
  });

  test("what the person opened during a handover is the page of that chat", async () => {
    const { browser, tabs, call, visit, signal } = setup();
    await visit("ca", A);
    expect(await tabs.show("ca", signal)).toBe(true);
    browser.popup("https://login.example/");
    await tabs.look("ca", signal);
    await visit("cb", B);
    expect(await call("ca", "get_url")).toMatchObject({ data: { url: "https://login.example/" } });
  });
});

test("a reference holds only while everything up to it is the same", () => {
  const before = ['- link "A" [ref=e1]', '- button "Buy" [ref=e2]', '- link "Z" [ref=e3]'];
  expect(sameUpTo("@e2", before, [...before.slice(0, 2), '- link "Y" [ref=e3]'])).toBe(true);
  expect(sameUpTo("@e2", before, ['- link "New" [ref=e1]', ...before.slice(1)])).toBe(false);
  expect(sameUpTo("@e2", before, [])).toBe(false);
  expect(sameUpTo("@e9", before, before)).toBe(false);
});
