import { expect } from "bun:test";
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
