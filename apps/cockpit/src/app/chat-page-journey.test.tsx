import { afterAll, expect, setSystemTime } from "bun:test";
import { HANDOFF_CARD_LINES } from "@shared/i18n/handoff-card-lines.ts";
import {
  DECLINED_SAVE_MESSAGES,
  DECLINED_SAVE_USAGE,
} from "@/features/chat/model/declined-save-fixture";
import type { Locale } from "@/lib/i18n";
import { CONVERSATION, conversationRecord, textMessage } from "./conversation-journey-fixtures";
import { journeys, mount } from "./journey-fixtures";
import { BASE_PERMISSIONS, USER } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const OTHER = "77777777-7777-4777-8777-777777777777";
const WAITING = "88888888-8888-4888-8888-888888888888";

const today = new Date(2026, 11, 5, 9);
setSystemTime(new Date(2026, 11, 5, 12));
afterAll(() => setSystemTime());
const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);

const record = (id: string, title: string, at: Date, extra: Record<string, unknown> = {}) => ({
  ...conversationRecord(title),
  id,
  updated_at: at.toISOString(),
  last_activity_at: at.toISOString(),
  ...extra,
});

const LIST = [
  record(CONVERSATION, "Rechnungen ablegen", today),
  record(OTHER, "Wochenbericht", yesterday, { visibility: "team" }),
  record(WAITING, "Preisseite beobachten", yesterday, { outcome: "awaiting_you" }),
];

async function open(path: string, locale: Locale) {
  return mount(path, {
    locale,
    permissions: [...BASE_PERMISSIONS, "conversation:read", "conversation:write"],
    routes: {
      "/v1/conversations": (url) => ({
        items: url.searchParams.get("hidden") === "only" ? [] : LIST,
        next_cursor: null,
      }),
      [`/v1/conversations/${CONVERSATION}`]: () => ({
        conversation: { ...conversationRecord("Rechnungen ablegen"), model: "claude-sonnet" },
        owner: { id: USER, kind: "user", name: "Mira" },
        created_resources: [],
        messages: [textMessage("m1", "user", "Lege die Rechnungen ab.")],
      }),
      [`/v1/conversations/${CONVERSATION}/tool-policies`]: () => ({
        policies: {},
        eligible_no_confirm_tools: [],
      }),
    },
  });
}

async function groupsAndPin(locale: Locale) {
  const app = await open("/chat/new", locale);
  app.at("/chat/new");
  const input = app.find("chat-composer-input");
  expect(app.dom.window.document.activeElement).toBe(input);
  const headings = [...app.dom.window.document.querySelectorAll("[data-slot=grouped-list] h2")].map(
    (heading) => heading.textContent,
  );
  expect(headings).toEqual([
    app.t("chat.group.waiting"),
    app.t("chat.group.today"),
    app.t("chat.group.yesterday"),
  ]);
  expect(app.find("conversation-item-2-waiting")).not.toBeNull();

  await app.press("conversation-item-1-menu");
  await app.press("conversation-item-1-pin");
  const pinned = app.dom.window.document.querySelector("[data-slot=grouped-list] section");
  expect(pinned?.querySelector("h2")?.textContent).toBe(app.t("chat.group.pinned"));
  expect(pinned?.textContent).toContain("Wochenbericht");
  expect(app.dom.window.localStorage.getItem("sk-chat-pinned")).toBe(JSON.stringify([OTHER]));

  await app.click("conversation-list-trigger");
  expect(app.find("chat-list-panel")).toBeNull();
  await app.click("chat-bar-new");
  expect(app.missingKeys()).toEqual([]);
}

async function detailsAndModel(locale: Locale) {
  const app = await open(`/chat/${CONVERSATION}`, locale);
  app.at(`/chat/${CONVERSATION}`);
  expect(app.find("chat-composer-model")?.textContent).toContain("claude-sonnet");
  expect(app.find("chat-context")).toBeNull();
  await app.click("chat-context-toggle");
  expect(app.find("chat-context")).not.toBeNull();
  expect(app.find("chat-context-toggle")?.getAttribute("aria-expanded")).toBe("true");
  await app.click("details-close");
  expect(app.find("chat-context")).toBeNull();
  expect(app.missingKeys()).toEqual([]);
}

async function pendingConversation(locale: Locale) {
  const app = await mount(`/chat/${CONVERSATION}`, {
    locale,
    permissions: [...BASE_PERMISSIONS, "conversation:read", "conversation:write"],
    routes: {
      "/v1/conversations": () => ({ items: LIST, next_cursor: null }),
      [`/v1/conversations/${CONVERSATION}`]: () => new Promise<never>(() => {}),
    },
  });
  app.at(`/chat/${CONVERSATION}`);
  const loading = app.find("chat-loading");
  expect(loading).not.toBeNull();
  expect(loading?.getAttribute("aria-busy")).toBe("true");
  expect(loading?.firstElementChild?.textContent).toBe(app.t("platform.inProgress"));
  expect(
    loading?.querySelector("[data-slot=chat-transcript-skeleton]")?.getAttribute("aria-hidden"),
  ).toBe("true");
  expect(loading?.querySelector("[data-slot=chat-transcript-skeleton]")).not.toBeNull();
  expect(loading?.querySelectorAll(".rounded-xl.px-4.py-3").length).toBe(4);
  expect(loading?.querySelectorAll(".justify-end").length).toBe(2);
  expect(app.find("chat-empty")).toBeNull();
  expect(app.missingKeys()).toEqual([]);
}

isolated("Chat page (de) › an opening conversation shows chat bubbles, not the empty prompt", () =>
  pendingConversation("de"),
);

isolated("Chat page (en) › an opening conversation shows chat bubbles, not the empty prompt", () =>
  pendingConversation("en"),
);

isolated("Chat page (de) › focus, groups, pin moves to Angeheftet, list closes", () =>
  groupsAndPin("de"),
);

isolated("Chat page (en) › focus, groups, pin moves to Pinned, list closes", () =>
  groupsAndPin("en"),
);

isolated("Chat page (de) › details open and close, the composer shows the model", () =>
  detailsAndModel("de"),
);

const CONNECTOR_NAME = "sofakit-oauth-test";
const CONNECTOR_ID = "c7777777-7777-4777-8777-777777777777";
const DECLINED_TITLE = `OAuth connector ${CONNECTOR_NAME}`;

async function declinedSave(locale: Locale) {
  const app = await mount(`/chat/${CONVERSATION}`, {
    locale,
    permissions: [...BASE_PERMISSIONS, "conversation:read", "conversation:write"],
    routes: {
      "/v1/conversations": () => ({ items: LIST, next_cursor: null }),
      [`/v1/conversations/${CONVERSATION}`]: () => ({
        conversation: {
          ...conversationRecord(DECLINED_TITLE),
          origin_client: "mcp",
          surface: "mcp",
        },
        owner: { id: USER, kind: "user", name: "Mira" },
        created_resources: [],
        messages: DECLINED_SAVE_MESSAGES,
        tool_calls: [],
        usage: DECLINED_SAVE_USAGE,
        resume_summary: {
          active_target: {
            kind: "connector",
            name: CONNECTOR_NAME,
            slug: CONNECTOR_NAME,
            id: CONNECTOR_ID,
            environment: "dev",
          },
          stage: "connector_drafting",
          focused_run: null,
          live_test: null,
          last_successful_probe: null,
          last_successful_preview: null,
          unsaved: false,
          pending_approval: null,
        },
      }),
      [`/v1/conversations/${CONVERSATION}/tool-policies`]: () => ({
        policies: {},
        eligible_no_confirm_tools: [],
      }),
    },
  });
  app.at(`/chat/${CONVERSATION}`);
  const document = app.dom.window.document;
  const transcript = app.find("chat-transcript")?.textContent ?? "";
  expect(transcript).not.toContain(HANDOFF_CARD_LINES.en.confirm);
  const groups = document.querySelectorAll("[data-cockpit-ui=chat-steps]");
  expect(groups.length).toBe(1);
  expect(groups[0]?.textContent).toContain(app.t("chat.steps.count.other", { count: 6 }));
  const rows = [...document.querySelectorAll("[data-testid=chat-transcript] [id^=chat-message]")];
  expect(rows.every((row) => (row.textContent ?? "").trim().length > 0)).toBe(true);
  expect(app.find("chat-declined")?.textContent).toContain(app.t("chat.declined.save"));
  expect(app.find("chat-declined-retry")?.textContent).toBe(app.t("chat.declined.retry"));
  expect(app.find("chat-usage")?.textContent).toBe(
    app.t("chat.usage.tokens", { amount: app.t("chat.usage.thousand", { value: "145" }) }),
  );
  await app.click("chat-context-toggle");
  const details = (app.find("chat-context")?.textContent ?? "")
    .split(CONNECTOR_NAME)
    .join(" ")
    .split(DECLINED_TITLE)
    .join(" ");
  expect(details.length).toBeGreaterThan(0);
  expect(details).toContain(app.t("chat.resume.next.probeConnector"));
  expect(details).not.toMatch(/\b[a-z]+_[a-z_]+\b/);
  expect(details).not.toMatch(/\b(ok|denied|null|undefined|mcp|dev)\b/);
  if (locale === "de")
    expect(details).not.toMatch(
      /\b(the|and|with|your|connector|draft|probe|target|next|origin)\b/i,
    );
  expect(app.missingKeys()).toEqual([]);
}

isolated("Chat page (de) › a declined MCP save merges its steps and offers a retry", () =>
  declinedSave("de"),
);

isolated("Chat page (en) › a declined MCP save merges its steps and offers a retry", () =>
  declinedSave("en"),
);
