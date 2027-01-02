import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentBrowserProcess } from "../../apps/desktop/src/runner/browser/agent-browser.ts";
import { createProfileTabs } from "../../apps/desktop/src/runner/browser/tabs.ts";

test("bug #1871: the fake browser opens a page for the Desktop runner's own tab handling", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fake-browser-"));
  try {
    const state = join(dir, "state.json");
    const log = join(dir, "log.jsonl");
    writeFileSync(
      state,
      JSON.stringify({
        version: "1.2.3",
        log,
        url: "about:blank",
        title: "Shop",
        snapshot: '- button "Pay" [ref=e1]',
      }),
    );
    const browser = createAgentBrowserProcess({
      command: ["node", "qa/desktop-chat-blackbox/fake-agent-browser.mjs", state],
      cwd: process.cwd(),
      env: process.env as Record<string, string>,
      version: "1.2.3",
      timeoutMs: 20_000,
    });
    const chat = createProfileTabs(browser, () => 0).client("chat-1");
    const { signal } = new AbortController();
    const url = "https://shop.example/checkout";
    expect(await chat.call("agent_browser_open", { url }, signal)).toEqual({
      ok: true,
      data: { url },
    });
    expect(await chat.call("agent_browser_snapshot", {}, signal)).toMatchObject({ ok: true });
    const tools = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line).tool);
    expect(tools).toEqual([
      "agent_browser_tab_list",
      "agent_browser_open",
      "agent_browser_snapshot",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
