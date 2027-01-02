import { afterAll, expect, setSystemTime } from "bun:test";
import { HANDOFF_CARD_LINES } from "@shared/i18n/handoff-card-lines.ts";
import {
  DECLINED_SAVE_MESSAGES,
  DECLINED_SAVE_USAGE,
} from "@/features/chat/model/declined-save-fixture";
import type { Locale } from "@/lib/i18n";
import {
  CREATED,
  chatRecord,
  FIRST,
  finishTurn,
  mountDrafts,
  refused,
  SECOND,
} from "./chat-draft-fixtures";
import { CONVERSATION, conversationRecord, textMessage } from "./conversation-journey-fixtures";
import { journeys, type MountOptions, mount } from "./journey-fixtures";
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

async function open(
  path: string,
  locale: Locale,
  extra: Pick<MountOptions, "bootstrap" | "routes"> = {},
) {
  return mount(path, {
    locale,
    permissions: [...BASE_PERMISSIONS, "conversation:read", "conversation:write"],
    ...(extra.bootstrap ? { bootstrap: extra.bootstrap } : {}),
    routes: {
      ...extra.routes,
      "/v1/conversations": (url) => ({
        items: url.searchParams.get("hidden") === "only" ? [] : LIST,
        next_cursor: null,
      }),
      [`/v1/conversations/${CONVERSATION}`]: () => ({
        conversation: { ...conversationRecord("Rechnungen ablegen"), model: "claude-sonnet-5-5" },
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
  const model = app.find("chat-composer-model");
  expect(model?.textContent).toContain("Claude Sonnet 5.5");
  expect(model?.textContent).not.toContain("claude-sonnet-5-5");
  expect(model?.getAttribute("title")).toBe("claude-sonnet-5-5");
  expect(app.find("chat-context")).toBeNull();
  await app.click("chat-context-toggle");
  expect(app.find("chat-context")).not.toBeNull();
  expect(app.find("chat-context-toggle")?.getAttribute("aria-expanded")).toBe("true");
  await app.click("details-close");
  expect(app.find("chat-context")).toBeNull();
  expect(app.missingKeys()).toEqual([]);
}

async function chooseModel(locale: Locale) {
  const patches: unknown[] = [];
  const app = await open(`/chat/${CONVERSATION}`, locale, {
    bootstrap: {
      ai_access: {
        configured: true,
        provider: "openai",
        model: "gpt-6.2-astra",
        own_key: true,
        chat_models: [
          { model: "gpt-6.2-astra", name: "GPT-6.2 Astra", provider: "openai", checked: null },
          {
            model: "claude-opus-5-5",
            name: "Claude Opus 5.5",
            provider: "anthropic",
            checked: true,
          },
          { model: "gpt-5.6-sol", name: "GPT-5.6 Sol", provider: "openai", checked: false },
        ],
      },
    },
    routes: {
      [`PATCH /v1/conversations/${CONVERSATION}`]: (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { model?: string };
        patches.push(body);
        return { ...conversationRecord("Rechnungen ablegen"), model: body.model ?? null };
      },
    },
  });
  app.at(`/chat/${CONVERSATION}`);
  const trigger = app.find("chat-composer-model");
  expect(trigger?.textContent).toContain("GPT-6.2 Astra");
  expect(trigger?.getAttribute("title")).toBe("gpt-6.2-astra");
  expect(trigger?.getAttribute("aria-label")).toBe(
    app.t("chat.composer.modelPick", { model: "GPT-6.2 Astra" }),
  );
  await app.press("chat-composer-model");
  expect(app.find("chat-composer-model-gpt-6.2-astra")?.textContent).toContain(
    app.t("chat.composer.modelUnchecked"),
  );
  const failed = app.find("chat-composer-model-gpt-5.6-sol");
  expect(failed?.textContent).toContain(app.t("chat.composer.modelFailed"));
  expect(failed?.getAttribute("aria-disabled")).toBe("true");
  await app.press("chat-composer-model-claude-opus-5-5");
  expect(patches).toEqual([{ model: "claude-opus-5-5" }]);
  expect(app.find("chat-composer-model")?.textContent).toContain("Claude Opus 5.5");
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

isolated("Chat page (de) › the composer switches to another chat model by its display name", () =>
  chooseModel("de"),
);
isolated("Chat page (en) › the composer switches to another chat model by its display name", () =>
  chooseModel("en"),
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

isolated("Chat drafts › text and files stay in their conversation", async () => {
  const chat = await mountDrafts(`/chat/${FIRST}`);
  await chat.type("For the invoices");
  await chat.attach("invoice.txt");
  await chat.open(SECOND);
  expect(chat.draft()).toBe("");
  expect(chat.files()).toBe("");
  await chat.type("For the report");
  await chat.send();
  expect(chat.sent.map((request) => request.path)).toEqual([
    `/v1/conversations/${SECOND}/messages`,
  ]);
  expect(chat.sent[0]?.body).toContain("For the report");
  await chat.open(FIRST);
  expect(chat.draft()).toBe("For the invoices");
  expect(chat.files()).toContain("invoice.txt");
  finishTurn(chat.sent[0]?.stream(), SECOND);
  await chat.app.settle(60);
  expect(chat.draft()).toBe("For the invoices");
  expect(chat.files()).toContain("invoice.txt");
});

isolated("Chat drafts › browser back and forward switch the draft too", async () => {
  const chat = await mountDrafts(`/chat/${FIRST}`);
  await chat.type("First draft");
  await chat.open(SECOND);
  await chat.type("Second draft");
  await chat.app.back();
  chat.app.at(`/chat/${FIRST}`);
  expect(chat.draft()).toBe("First draft");
  await chat.app.forward();
  chat.app.at(`/chat/${SECOND}`);
  expect(chat.draft()).toBe("Second draft");
});

isolated("Chat drafts › a prompt from a link is filled in once", async () => {
  const chat = await mountDrafts("/chat/new?prompt=Suggested");
  expect(chat.draft()).toBe("Suggested");
  await chat.type("Rewritten");
  await chat.open(FIRST);
  expect(chat.draft()).toBe("");
  await chat.app.back();
  expect(chat.draft()).toBe("Rewritten");
});

isolated("Chat drafts › a new chat keeps its draft when it receives its id", async () => {
  const chat = await mountDrafts("/chat/new");
  await chat.type("Start");
  await chat.send();
  await chat.type("Typed while it answers");
  const turn = chat.sent[0]?.stream();
  if (!turn) throw new Error("the first message was never sent");
  turn.push("conversation_started", { conversation: chatRecord(CREATED) });
  chat.list(CREATED);
  await chat.app.settle(60);
  chat.app.at(`/chat/${CREATED}`);
  expect(chat.draft()).toBe("Typed while it answers");
  finishTurn(turn, CREATED);
  await chat.app.settle(60);
  expect(chat.draft()).toBe("Typed while it answers");
  await chat.startNew();
  expect(chat.draft()).toBe("");
  await chat.open(CREATED);
  expect(chat.draft()).toBe("Typed while it answers");
});

isolated("Chat drafts › a new chat left before its id arrives owns its draft", async () => {
  const chat = await mountDrafts("/chat/new");
  await chat.type("Start");
  await chat.send();
  await chat.type("Belongs to the first new chat");
  await chat.startNew();
  expect(chat.draft()).toBe("");
  await chat.type("Belongs to the second new chat");
  const turn = chat.sent[0]?.stream();
  if (!turn) throw new Error("the first message was never sent");
  turn.push("conversation_started", { conversation: chatRecord(CREATED) });
  chat.list(CREATED);
  finishTurn(turn, CREATED);
  await chat.app.settle(60);
  expect(chat.draft()).toBe("Belongs to the second new chat");
  await chat.open(CREATED);
  expect(chat.draft()).toBe("Belongs to the first new chat");
  await chat.startNew();
  expect(chat.draft()).toBe("Belongs to the second new chat");
});

for (const started of [false, true]) {
  isolated(
    `Chat › an answer that finishes after the person left ${started ? "a started" : "a new"} chat keeps their page`,
    async () => {
      const chat = await mountDrafts("/chat/new");
      await chat.type("Start");
      await chat.send();
      const turn = chat.sent[0]?.stream();
      if (!turn) throw new Error("the first message was never sent");
      const begin = async () => {
        turn.push("conversation_started", { conversation: chatRecord(CREATED) });
        await chat.app.settle(60);
      };
      if (started) await begin();
      await chat.app.click("nav-settings");
      const left = chat.app.dom.window.location.pathname;
      expect(left).toContain("/settings");
      if (!started) await begin();
      chat.list(CREATED);
      finishTurn(turn, CREATED);
      await chat.app.settle(60);
      expect(chat.app.dom.window.location.pathname).toBe(left);
      expect(chat.app.find("chat-composer-input")).toBeNull();
    },
  );
}

isolated("Chat drafts › a failed send returns to the conversation it came from", async () => {
  const chat = await mountDrafts(`/chat/${FIRST}`);
  await chat.type("Failed text");
  await chat.send();
  await chat.open(SECOND);
  await chat.type("Typed elsewhere");
  await chat.answer(chat.sent[0], refused());
  expect(chat.draft()).toBe("Typed elsewhere");
  await chat.open(FIRST);
  expect(chat.draft()).toBe("Failed text");
});

isolated("Chat drafts › a late failure keeps newer text of the same conversation", async () => {
  const chat = await mountDrafts(`/chat/${FIRST}`);
  await chat.type("Failed text");
  await chat.send();
  await chat.open(SECOND);
  await chat.open(FIRST);
  await chat.type("Newer text");
  await chat.answer(chat.sent[0], refused());
  expect(chat.draft()).toBe("Failed text\n\nNewer text");
});

isolated("Chat drafts › a new chat that fails unsaved comes back under New", async () => {
  const chat = await mountDrafts("/chat/new");
  await chat.type("Never saved");
  await chat.send();
  await chat.open(FIRST);
  await chat.answer(chat.sent[0], refused());
  expect(chat.draft()).toBe("");
  await chat.startNew();
  expect(chat.draft()).toBe("Never saved");
});

isolated(
  "Chat drafts › an upload finishing after a switch stays with its conversation",
  async () => {
    const chat = await mountDrafts(`/chat/${FIRST}`);
    await chat.attach("invoice.txt");
    await chat.type("Read this");
    await chat.send();
    expect(chat.sent[0]?.path).toBe(`/v1/conversations/${FIRST}/attachments`);
    await chat.open(SECOND);
    await chat.answer(chat.sent[0], Response.json({ id: "fid-1", slug: "invoice" }));
    expect(chat.files()).toBe("");
    expect(chat.sent[1]?.path).toBe(`/v1/conversations/${FIRST}/messages`);
    expect(chat.sent[1]?.body).toContain("@attachment:invoice");
    await chat.answer(chat.sent[1], refused());
    expect(chat.files()).toBe("");
    await chat.open(FIRST);
    expect(chat.draft()).toBe("Read this");
    expect(chat.files()).toContain("invoice.txt");
  },
);

isolated("Chat drafts › a handed over file of a failed send is not offered elsewhere", async () => {
  const chat = await mountDrafts(`/chat/${FIRST}`, ["handover.txt"]);
  expect(chat.files()).toContain("handover.txt");
  await chat.type("Use the file");
  await chat.send();
  await chat.app.settle(60);
  expect(chat.draft()).toBe("Use the file");
  await chat.open(SECOND);
  expect(chat.files()).toBe("");
  await chat.open(FIRST);
  expect(chat.files()).toContain("handover.txt");
});

isolated("Chat drafts › a new chat whose upload fails after a switch is in the list", async () => {
  const chat = await mountDrafts("/chat/new");
  await chat.attach("invoice.txt");
  await chat.type("Read this");
  await chat.send();
  await chat.open(FIRST);
  chat.list(CREATED);
  await chat.answer(chat.sent[0], Response.json({ conversation: chatRecord(CREATED) }));
  expect(chat.sent[1]?.path).toBe(`/v1/conversations/${CREATED}/attachments`);
  await chat.answer(chat.sent[1], refused());
  expect(chat.draft()).toBe("");
  expect(chat.files()).toBe("");
  await chat.open(CREATED);
  expect(chat.draft()).toBe("Read this");
  expect(chat.files()).toContain("invoice.txt");
});

isolated("Chat › a failed upload comes back although a newer message was stored", async () => {
  const chat = await mountDrafts(`/chat/${FIRST}`);
  await chat.attach("big.txt");
  await chat.type("With the file");
  await chat.send();
  await chat.open(SECOND);
  await chat.open(FIRST);
  await chat.type("Newer");
  await chat.send();
  chat.store(FIRST, "Newer");
  finishTurn(chat.sent[1]?.stream(), FIRST);
  await chat.app.settle(200);
  await chat.answer(chat.sent[0], refused());
  await chat.app.settle(200);
  expect(chat.draft()).toBe("With the file");
  expect(chat.files()).toContain("big.txt");
});
