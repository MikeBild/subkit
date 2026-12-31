import { expect } from "bun:test";
import { CREATED, chatRecord, FIRST, finishTurn, mountDrafts, SECOND } from "./chat-draft-fixtures";
import { CONVERSATION, conversationRecord, outcome } from "./conversation-journey-fixtures";
import { journeys, type LiveStream, liveStream, mount } from "./journey-fixtures";
import { BASE_PERMISSIONS, USER } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);
const TITLE = "Open issues";
const FOLLOW_UP = "Also list the closed ones.";

isolated("Chat › a message typed during a turn waits and is sent exactly once", async () => {
  const turns: LiveStream[] = [liveStream(), liveStream()];
  const sent: { path: string; body: unknown }[] = [];
  const app = await mount("/chat?prompt=Open%20issues", {
    permissions: [...BASE_PERMISSIONS, "conversation:read", "conversation:write"],
    routes: {
      "POST /v1/conversations(/.*)?": (url, init) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        sent.push({ path: url.pathname, body });
        return (turns[sent.length - 1] ?? liveStream()).response();
      },
      "/v1/conversations": () => ({ items: [conversationRecord(TITLE)], next_cursor: null }),
      [`/v1/conversations/${CONVERSATION}`]: () => ({
        conversation: conversationRecord(TITLE),
        owner: { id: USER, kind: "user", name: "Mira" },
        created_resources: [],
        messages: [],
        tool_calls: [],
      }),
      [`/v1/conversations/${CONVERSATION}/tool-policies`]: () => ({
        policies: {},
        eligible_no_confirm_tools: [],
      }),
    },
  });
  await app.click("chat-composer-submit");
  const [first, second] = turns as [LiveStream, LiveStream];
  first.push("conversation_started", { conversation: conversationRecord(TITLE) });
  await app.settle();
  expect(sent).toHaveLength(1);

  const input = app.find("chat-composer-input") as HTMLTextAreaElement | null;
  expect(input?.disabled).toBe(false);
  await app.fill("chat-composer-input", FOLLOW_UP);
  await app.key("chat-composer-input", "Enter");
  expect(app.find("chat-queued")?.textContent).toContain(FOLLOW_UP);
  expect(app.find("chat-queued")?.textContent).toContain(app.t("chat.queue.pending"));
  expect(sent).toHaveLength(1);

  first.push(...outcome(conversationRecord(TITLE)));
  first.close();
  await app.settle(200);
  await app.settle(200);
  expect(sent).toHaveLength(2);
  expect(JSON.stringify(sent[1]?.body)).toContain(FOLLOW_UP);
  expect(app.find("chat-queued")).toBeNull();

  second.push(...outcome(conversationRecord(TITLE)));
  second.close();
  await app.settle(200);
  expect(sent).toHaveLength(2);
  expect(app.missingKeys()).toEqual([]);
});

isolated("Chat › a queued message becomes the draft of its conversation on a switch", async () => {
  const chat = await mountDrafts(`/chat/${FIRST}`);
  await chat.type("Running");
  await chat.send();
  await chat.stage("handover.txt");
  await chat.type("Queued next");
  await chat.send();
  expect(chat.queued()).toContain("Queued next");
  expect(chat.files()).toBe("");
  await chat.type("Still typing");
  await chat.open(SECOND);
  expect(chat.queued()).toBe("");
  expect(chat.draft()).toBe("");
  expect(chat.files()).toBe("");
  expect(chat.sent).toHaveLength(1);

  finishTurn(chat.sent[0]?.stream(), FIRST);
  await chat.app.settle(60);
  expect(chat.sent).toHaveLength(1);

  await chat.open(FIRST);
  await chat.app.settle(60);
  expect(chat.queued()).toBe("");
  expect(chat.draft()).toBe("Queued next\n\nStill typing");
  expect(chat.files()).toContain("handover.txt");
  expect(chat.sent).toHaveLength(1);
});

isolated("Chat › removing a queued message gives its handed over file back", async () => {
  const chat = await mountDrafts(`/chat/${FIRST}`);
  await chat.type("Running");
  await chat.send();
  await chat.stage("handover.txt");
  await chat.type("Queued next");
  await chat.send();
  expect(chat.files()).toBe("");
  await chat.app.click("chat-queued-remove");
  expect(chat.queued()).toBe("");
  expect(chat.files()).toContain("handover.txt");
});

isolated("Chat › a queued message is never sent into the conversation switched to", async () => {
  const chat = await mountDrafts(`/chat/${FIRST}`);
  await chat.type("Running");
  await chat.send();
  await chat.type("Queued next");
  await chat.send();
  await chat.open(SECOND);
  await chat.app.settle(60);
  expect(chat.sent.map((request) => request.path)).toEqual([`/v1/conversations/${FIRST}/messages`]);
  await chat.app.back();
  await chat.app.settle(60);
  expect(chat.sent).toHaveLength(1);
  expect(chat.draft()).toBe("Queued next");
});

isolated(
  "Chat › a queued message continues its new chat when the first turn breaks off",
  async () => {
    const chat = await mountDrafts("/chat/new");
    await chat.type("First message");
    await chat.send();
    const turn = chat.sent[0]?.stream();
    turn?.push("conversation_started", { conversation: chatRecord(CREATED) });
    chat.list(CREATED);
    await chat.app.settle(60);
    await chat.type("Queued next");
    await chat.send();
    turn?.close();
    await chat.app.settle(200);
    await chat.app.settle(200);
    expect(chat.sent).toHaveLength(2);
    expect(chat.sent[1]?.path).toBe(`/v1/conversations/${CREATED}/messages`);
    expect(chat.sent[1]?.body).toContain("Queued next");
  },
);
