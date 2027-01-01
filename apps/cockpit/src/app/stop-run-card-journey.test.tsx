import { expect } from "bun:test";
import type { Locale } from "@/lib/i18n";
import {
  CONVERSATION,
  confirmCall,
  conversationRecord,
  pendingApproval,
  textMessage,
  workflowTarget,
} from "./conversation-journey-fixtures";
import { journeys, mount } from "./journey-fixtures";
import { BASE_PERMISSIONS, RUN, runDetail, USER } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const ELICITATION = "77777777-7777-4777-8777-777777777777";
const CALL = "88888888-8888-4888-8888-888888888888";
const TITLE = "Stop the import";
const QUESTION = "Policy requires confirmation before running abort_execution. Proceed?";
const INTENT = "execute_confirmed_tool_call";

const asked = pendingApproval(ELICITATION, CALL, QUESTION);

const detail = {
  conversation: conversationRecord(TITLE, "awaiting_input"),
  owner: { id: USER, kind: "user", name: "Mira" },
  created_resources: [],
  messages: [textMessage("m1", "user", "Stop that run.")],
  tool_calls: [
    {
      ...confirmCall(CALL, QUESTION, INTENT),
      tool: "abort_execution",
      input: { execution_id: RUN },
    },
  ],
  draft: null,
  playbook: null,
  resume_summary: {
    active_target: workflowTarget,
    stage: "awaiting_approval",
    focused_run: null,
    live_test: null,
    last_successful_probe: null,
    last_successful_preview: null,
    unsaved: false,
    pending_approval: { ...asked, prompt: { question: QUESTION, intent_kind: INTENT } },
  },
};

async function cardNamesTheRun(locale: Locale) {
  const app = await mount(`/chat/${CONVERSATION}`, {
    locale,
    permissions: [...BASE_PERMISSIONS, "conversation:read"],
    routes: {
      [`/v1/conversations/${CONVERSATION}`]: () => detail,
      "/v1/conversations": () => ({ items: [conversationRecord(TITLE)], next_cursor: null }),
      [`/v1/executions/${RUN}`]: () => ({ ...runDetail, workflow_name: "Invoice import" }),
    },
  });
  const card = app.find("chat-approval")?.textContent;
  expect(card).toContain(app.t("chat.runStop.named", { run: RUN, name: "Invoice import" }));
  expect(card).not.toContain(app.t("chat.decision.gatedAction"));
  expect(app.missingKeys()).toEqual([]);
}

isolated("Stop a run (de) › the card names the run and its workflow", () => cardNamesTheRun("de"));

isolated("Stop a run (en) › the card names the run and its workflow", () => cardNamesTheRun("en"));
