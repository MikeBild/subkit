import { z } from "zod";
import type { AgentBrowserClient, AgentBrowserResult } from "./agent-browser.ts";
import { SNAPSHOT_ARGS, snapshotText } from "./page-read.ts";

export const MAX_CHAT_TABS = 8;
export const TABS_RECHECK_MS = 60_000;
export const POPUP_WATCH_MS = 10_000;
const SETTLE_TRIES = 3;

const TabListSchema = z.object({
  tabs: z.array(
    z.object({
      tabId: z.string(),
      targetId: z.string(),
      active: z.boolean(),
      url: z.string().nullish(),
    }),
  ),
});
type OpenTab = z.infer<typeof TabListSchema>["tabs"][number];

const OPENS_WINDOWS: ReadonlySet<string> = new Set(["agent_browser_click", "agent_browser_press"]);
const READS: ReadonlySet<string> = new Set([
  "agent_browser_snapshot",
  "agent_browser_get_text",
  "agent_browser_get_url",
  "agent_browser_get_title",
  "agent_browser_eval",
  "agent_browser_screenshot",
]);

const PAGE_CHANGED: AgentBrowserResult = {
  ok: false,
  code: "page_changed",
  error: "The page changed since it was last read.",
};
const UNREADABLE: AgentBrowserResult = {
  ok: false,
  code: "browser_unreadable",
  error: "The browser tool did not list its tabs.",
};

interface ChatTab {
  targets: string[];
  current: string | null;
  url: string | null;
  read: readonly string[];
  now: readonly string[] | null;
  used: number;
  watch_until: number;
}

type Failure = Extract<AgentBrowserResult, { ok: false }>;

export interface ProfileTabs {
  client(chat: string): AgentBrowserClient;
  show(chat: string, signal: AbortSignal): Promise<boolean>;
  look(chat: string, signal: AbortSignal): Promise<void>;
  end(chat: string, signal: AbortSignal): Promise<boolean>;
  closed(): void;
}

export function refLines(snapshot: string): string[] {
  return snapshot.split("\n").filter((line) => /\[[^\]]*\bref=e\d+/.test(line));
}

export function sameUpTo(
  ref: string,
  before: readonly string[],
  after: readonly string[],
): boolean {
  const named = new RegExp(`\\bref=${ref.replace(/^@/, "")}\\b`);
  const at = before.findIndex((line) => named.test(line));
  return at >= 0 && before.slice(0, at + 1).every((line, index) => after[index] === line);
}

function webAddress(url: string | null | undefined): string | null {
  return url && /^https?:/i.test(url) ? url : null;
}

export function createProfileTabs(browser: AgentBrowserClient, now: () => number): ProfileTabs {
  const chats = new Map<string, ChatTab>();
  let acting: string | null = null;
  let checked_at = Number.NEGATIVE_INFINITY;

  const chatOf = (chat: string): ChatTab => {
    const known = chats.get(chat) ?? {
      targets: [],
      current: null,
      url: null,
      read: [],
      now: null,
      used: 0,
      watch_until: 0,
    };
    chats.set(chat, known);
    return known;
  };

  const othersOpen = (chat: string) =>
    [...chats].some(([key, other]) => key !== chat && other.targets.length > 0);

  const watched = (chat: string) => {
    const own = chatOf(chat);
    return othersOpen(chat) && (own.targets.length > 1 || now() < own.watch_until);
  };

  const forget = (own: ChatTab) => {
    own.targets = [];
    own.current = null;
  };

  const list = async (signal: AbortSignal): Promise<OpenTab[] | Failure> => {
    const result = await browser.call("agent_browser_tab_list", {}, signal);
    if (!result.ok) return result;
    const parsed = TabListSchema.safeParse(result.data);
    return parsed.success ? parsed.data.tabs : (UNREADABLE as Failure);
  };

  const assign = (open: readonly OpenTab[]) => {
    const ids = new Set(open.map((tab) => tab.targetId));
    const known = new Set([...chats.values()].flatMap((chat) => chat.targets));
    const same_browser = [...known].some((id) => ids.has(id));
    for (const chat of chats.values()) {
      chat.targets = chat.targets.filter((id) => ids.has(id));
      if (chat.current !== null && !ids.has(chat.current)) chat.current = null;
    }
    const actor = acting === null ? undefined : chats.get(acting);
    if (!actor || !same_browser) return;
    for (const { targetId } of open) if (!known.has(targetId)) actor.targets.push(targetId);
    const active = open.find((tab) => tab.active);
    if (active && actor.targets.includes(active.targetId)) {
      actor.current = active.targetId;
      actor.url = webAddress(active.url) ?? actor.url;
    }
  };

  const makeRoom = async (open: readonly OpenTab[], chat: string, signal: AbortSignal) => {
    const others = [...chats].filter(([key, other]) => key !== chat && other.targets.length > 0);
    if (others.length < MAX_CHAT_TABS) return;
    others.sort(([, a], [, b]) => a.used - b.used);
    for (const [, oldest] of others.slice(0, others.length - MAX_CHAT_TABS + 1)) {
      for (const { tabId, targetId } of open)
        if (oldest.targets.includes(targetId))
          await browser.call("agent_browser_tab_close", { tab: tabId }, signal);
      forget(oldest);
    }
  };

  const adopt = (own: ChatTab, target: string) => {
    own.targets.push(target);
    own.current = target;
  };

  const create = async (
    own: ChatTab,
    chat: string,
    open: readonly OpenTab[],
    signal: AbortSignal,
  ): Promise<Failure | null> => {
    const owned = new Set([...chats.values()].flatMap((entry) => entry.targets));
    const empty = open.find((tab) => tab.active && !owned.has(tab.targetId));
    if (empty && !webAddress(empty.url)) {
      adopt(own, empty.targetId);
      return null;
    }
    await makeRoom(open, chat, signal);
    const made = await browser.call("agent_browser_tab_new", {}, signal);
    if (!made.ok) return made;
    const target = z.object({ targetId: z.string() }).safeParse(made.data);
    if (!target.success) return UNREADABLE as Failure;
    adopt(own, target.data.targetId);
    return null;
  };

  const settle = async (
    chat: string,
    signal: AbortSignal,
    opening: boolean,
  ): Promise<Failure | null> => {
    const own = chatOf(chat);
    own.used = now();
    if (acting === chat && now() - checked_at < TABS_RECHECK_MS && !watched(chat)) return null;
    const open = await list(signal);
    if (!Array.isArray(open)) return open;
    assign(open);
    acting = null;
    const wanted = open.find((tab) => tab.targetId === (own.current ?? own.targets.at(-1) ?? null));
    if (wanted) {
      own.current = wanted.targetId;
      if (!wanted.active) {
        const switched = await browser.call(
          "agent_browser_tab_switch",
          { tab: wanted.tabId },
          signal,
        );
        if (!switched.ok) return switched;
        const fresh = await browser.call("agent_browser_snapshot", SNAPSHOT_ARGS, signal);
        own.now = fresh.ok ? refLines(snapshotText(fresh.data)) : [];
      }
    } else {
      const failure = await create(own, chat, open, signal);
      if (failure) return failure;
      own.now = [];
      if (own.url !== null && !opening) {
        const again = await browser.call("agent_browser_open", { url: own.url }, signal);
        if (!again.ok) return again;
      }
    }
    acting = chat;
    checked_at = now();
    return null;
  };

  const note = (own: ChatTab, tool: string, data: unknown) => {
    if (OPENS_WINDOWS.has(tool)) own.watch_until = now() + POPUP_WATCH_MS;
    if (tool === "agent_browser_snapshot") {
      own.read = refLines(snapshotText(data));
      own.now = null;
    }
    if (tool === "agent_browser_open" || tool === "agent_browser_get_url") {
      const { url } = Object(data) as { url?: unknown };
      own.url = webAddress(typeof url === "string" ? url : null) ?? own.url;
    }
  };

  return {
    client: (chat) => ({
      async call(tool, args, signal) {
        const own = chatOf(chat);
        for (let attempt = 1; ; attempt += 1) {
          const failure = await settle(chat, signal, tool === "agent_browser_open");
          if (failure) return failure;
          const { selector } = args as { selector?: unknown };
          if (own.now !== null && typeof selector === "string" && selector.startsWith("@"))
            if (!sameUpTo(selector, own.read, own.now)) return PAGE_CHANGED;
          const result = await browser.call(tool, args, signal);
          if (READS.has(tool) && watched(chat)) {
            const open = await list(signal);
            if (!Array.isArray(open)) return open;
            const active = open.find((tab) => tab.active);
            const elsewhere = [...chats].some(
              ([key, other]) =>
                key !== chat && active !== undefined && other.targets.includes(active.targetId),
            );
            if (elsewhere) {
              if (attempt >= SETTLE_TRIES) return PAGE_CHANGED;
              continue;
            }
          }
          if (result.ok) note(own, tool, result.data);
          else if (OPENS_WINDOWS.has(tool)) own.watch_until = now() + POPUP_WATCH_MS;
          return result;
        }
      },
    }),
    async show(chat, signal) {
      return (await settle(chat, signal, false)) === null;
    },
    async look(chat, signal) {
      if (acting !== chat) return;
      const open = await list(signal);
      if (Array.isArray(open)) assign(open);
      const own = chatOf(chat);
      own.watch_until = now() + POPUP_WATCH_MS;
    },
    async end(chat, signal) {
      const own = chats.get(chat);
      const others = othersOpen(chat);
      const open = others ? await list(signal) : null;
      if (Array.isArray(open)) assign(open);
      const targets = new Set(own?.targets);
      chats.delete(chat);
      if (acting === chat) acting = null;
      if (!Array.isArray(open) || !othersOpen(chat)) return false;
      for (const { tabId, targetId } of open) {
        if (!targets.has(targetId)) continue;
        const closed = await browser.call("agent_browser_tab_close", { tab: tabId }, signal);
        if (!closed.ok) return false;
      }
      return true;
    },
    closed() {
      for (const chat of chats.values()) forget(chat);
      acting = null;
    },
  };
}
