import { expect } from "bun:test";
import { de as ui } from "@ui/i18n/de";
import {
  CONVERSATION,
  conversationRecord,
  outcome,
  textMessage,
} from "./conversation-journey-fixtures";
import { journeys, mount, stream } from "./journey-fixtures";
import { BASE_PERMISSIONS, WORKFLOW } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const PROMPT = "Why did the last run fail?";
const TITLE = "Last run";

function sendingScenario() {
  const starts: Record<string, unknown>[] = [];
  let started = false;
  const routes = {
    "POST /v1/conversations": (_url: URL, init?: RequestInit) => {
      starts.push(JSON.parse(String(init?.body ?? "{}")));
      started = true;
      return stream([
        ["conversation_started", { conversation: conversationRecord(TITLE) }],
        outcome(conversationRecord(TITLE)),
      ]);
    },
    "/v1/conversations": () => ({
      items: started ? [conversationRecord(TITLE)] : [],
      next_cursor: null,
    }),
    [`/v1/conversations/${CONVERSATION}`]: () => ({
      conversation: conversationRecord(TITLE),
      messages: [textMessage("m1", "user", PROMPT)],
      tool_calls: [],
      draft: null,
      playbook: null,
      resume_summary: null,
    }),
    [`/v1/conversations/${CONVERSATION}/tool-policies`]: () => ({
      policies: {},
      eligible_no_confirm_tools: [],
    }),
  };
  return { routes, starts };
}

isolated(
  "Chat dock › sending from a page starts the conversation with the page context",
  async () => {
    const flow = sendingScenario();
    const app = await mount(`/workflows/${WORKFLOW}`, {
      permissions: [...BASE_PERMISSIONS, "conversation:read"],
      routes: flow.routes,
    });
    const dock = app.find("chat-dock");
    const input = dock?.querySelector("input");
    if (!dock || !input) throw new Error("the chat dock is missing on the workflow page");
    await app.fillElement(input, PROMPT);
    const send = dock.querySelector(`button[aria-label="${ui.dock.send}"]`);
    if (!send) throw new Error("the chat dock has no send button");
    await app.pressElement(send);
    await app.settle(40);
    expect(app.seen).toContain("POST /v1/conversations");
    expect(flow.starts).toHaveLength(1);
    expect(String(flow.starts[0]?.initial_message)).toContain(PROMPT);
    expect(flow.starts[0]).toMatchObject({ workflow_id: WORKFLOW });
    expect(new URLSearchParams(app.dom.window.location.search).has("send")).toBe(false);
    expect(app.text()).toContain(PROMPT);
  },
);
