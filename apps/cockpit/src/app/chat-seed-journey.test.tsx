import { expect } from "bun:test";
import { CONVERSATION, conversationRecord, outcome } from "./conversation-journey-fixtures";
import { journeys, type LiveStream, liveStream, mount } from "./journey-fixtures";
import { BASE_PERMISSIONS, USER } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);
const TITLE = "Gmail check";
const CONNECTOR = "32910aba-c4ab-4cf7-afca-ef8aa66f3712";
const FOLLOW_UP = "And how do I renew it?";

function routes(sent: { body: unknown }[], turns: LiveStream[], connector: () => unknown) {
  return {
    "POST /v1/conversations(/.*)?": (_url: URL, init?: RequestInit) => {
      sent.push({ body: init?.body ? JSON.parse(String(init.body)) : null });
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
    [`/v1/connectors/${CONNECTOR}`]: connector,
  };
}

const PERMISSIONS = [
  ...BASE_PERMISSIONS,
  "conversation:read",
  "conversation:write",
  "connector:read",
];

isolated(
  "Chat › a chat started with an @ reference stays writable after the first turn",
  async () => {
    const turns: LiveStream[] = [liveStream(), liveStream()];
    const sent: { body: unknown }[] = [];
    const app = await mount(
      `/chat?prompt=Why%20does%20it%20fail&references=connector:${CONNECTOR}`,
      {
        permissions: PERMISSIONS,
        routes: routes(sent, turns, () => ({
          id: CONNECTOR,
          display_name: "Gmail",
          slug: "google-gmail",
        })),
      },
    );
    await app.settle(200);
    await app.click("chat-composer-submit");
    const [first, second] = turns as [LiveStream, LiveStream];
    first.push("conversation_started", { conversation: conversationRecord(TITLE) });
    first.push(...outcome(conversationRecord(TITLE)));
    first.close();
    await app.settle(200);
    await app.settle(200);
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0]?.body)).toContain(CONNECTOR);

    const input = app.find("chat-composer-input") as HTMLTextAreaElement | null;
    expect(input?.disabled).toBe(false);
    await app.fill("chat-composer-input", FOLLOW_UP);
    await app.key("chat-composer-input", "Enter");
    await app.settle(200);
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent[1]?.body)).toContain(FOLLOW_UP);
    second.push(...outcome(conversationRecord(TITLE)));
    second.close();
    await app.settle(200);
    expect(app.missingKeys()).toEqual([]);
  },
);

isolated("Chat › a reference that cannot load never locks the input", async () => {
  const sent: { body: unknown }[] = [];
  const app = await mount(`/chat?references=connector:${CONNECTOR}`, {
    permissions: PERMISSIONS,
    routes: routes(sent, [liveStream()], () => new Response("{}", { status: 500 })),
  });
  await app.settle(200);
  await app.settle(200);
  const input = app.find("chat-composer-input") as HTMLTextAreaElement | null;
  expect(input?.disabled).toBe(false);
  await app.fill("chat-composer-input", FOLLOW_UP);
  expect(input?.value).toContain(FOLLOW_UP);
  expect(app.missingKeys()).toEqual([]);
});
