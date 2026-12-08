import { expect } from "bun:test";
import type { Locale } from "@/lib/i18n";
import {
  CONVERSATION,
  confirmCall,
  conversationRecord,
  follow,
  LATER,
  outcome,
  pendingApproval,
  textMessage,
  workflowTarget,
} from "./conversation-journey-fixtures";
import { journeys, mount, stream } from "./journey-fixtures";
import {
  BASE_PERMISSIONS,
  NOW,
  RUN,
  runDetail,
  USER,
  WORKFLOW,
  workflow,
} from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const SAVE = "a1111111-1111-4111-8111-111111111111";
const SAVE_CALL = "a2222222-2222-4222-8222-222222222222";
const RUN_ONCE = "a3333333-3333-4333-8333-333333333333";
const RUN_CALL = "a4444444-4444-4444-8444-444444444444";
const RECEIPT = "a5555555-5555-4555-8555-555555555555";
const AUTHORITY = "a6666666-6666-4666-8666-666666666666";
const DIGEST = "a".repeat(64);
const TITLE = "TestFlight invite";
const PROMPT = "Invite every new tester to TestFlight by Gmail.";
const SAVE_QUESTION = "Save the workflow draft?";
const RUN_QUESTION = "Run the workflow once now?";

type Stage = "draft" | "saved" | "ran";

function detail(stage: Stage) {
  const saveCall = confirmCall(SAVE_CALL, SAVE_QUESTION, "save_workflow_draft");
  const runCall = confirmCall(RUN_CALL, RUN_QUESTION, "run_workflow", workflow.slug);
  const pending =
    stage === "draft"
      ? pendingApproval(SAVE, SAVE_CALL, SAVE_QUESTION)
      : stage === "saved"
        ? pendingApproval(RUN_ONCE, RUN_CALL, RUN_QUESTION)
        : null;
  return {
    conversation: conversationRecord(TITLE, pending ? "awaiting_input" : "active"),
    owner: { id: USER, kind: "user", name: "Mira" },
    created_resources:
      stage === "draft"
        ? []
        : [{ kind: "workflow", id: WORKFLOW, name: workflow.name, slug: workflow.slug }],
    messages: [
      textMessage("m1", "user", PROMPT),
      textMessage("m2", "assistant", "The draft reads new testers and sends one invite each."),
    ],
    tool_calls: stage === "draft" ? [saveCall] : [saveCall, runCall],
    draft: null,
    playbook: null,
    resume_summary: {
      active_target: workflowTarget,
      stage:
        stage === "draft" ? "workflow_draft" : stage === "saved" ? "workflow_saved" : "run_focus",
      focused_run: null,
      live_test: stage === "ran" ? { execution_id: RUN, status: "succeeded" } : null,
      last_successful_probe: null,
      last_successful_preview: null,
      unsaved: stage === "draft",
      pending_approval: pending,
    },
  };
}

function receipt(activate: boolean, completed: boolean) {
  const grant = { environment: "prod", valid_from: NOW, valid_until: null, max_runs: null };
  return {
    receipt_id: RECEIPT,
    status: completed ? "completed" : "pending",
    snapshot_digest: DIGEST,
    expires_at: LATER,
    workflow_name: workflow.name,
    workflow_slug: workflow.slug,
    reviewed_version_number: null,
    environment: "prod",
    description: "Reads new testers and sends one invite each.",
    checks: [],
    effects: [
      {
        step_id: "send",
        connector_name: "Gmail",
        connector_slug: "gmail",
        effect: "write",
        target: "messages.send",
        details: [],
      },
    ],
    affected_triggers: [],
    actions: { activate, grant: activate ? grant : null, schedule: null },
    suggested_actions: { activate: true, grant, schedule: null },
    run_input_available: true,
    environment_blocks: [],
    approval: { required: true, reason: "none" },
    result: completed
      ? {
          workflow_id: WORKFLOW,
          authority_id: AUTHORITY,
          schedule_id: null,
          saved: true,
          activated: activate,
          granted: activate,
          pair_request_id: null,
          approval_source: "click",
          run: null,
        }
      : null,
  };
}

async function chatToRun(locale: Locale) {
  let stage: Stage | null = null;
  const bodies: Record<string, unknown[]> = {};
  const record = (key: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    bodies[key] = [...(bodies[key] ?? []), body];
    return body as Record<string, unknown>;
  };
  const base = `/v1/conversations/${CONVERSATION}`;
  const app = await mount("/chat/new", {
    locale,
    permissions: [...BASE_PERMISSIONS, "conversation:read"],
    routes: {
      "POST /v1/conversations": (_url, init) => {
        record("start", init);
        stage = "draft";
        return stream([
          ["conversation_started", { conversation: conversationRecord(TITLE, "awaiting_input") }],
          outcome(conversationRecord(TITLE, "awaiting_input"), "awaiting_input"),
        ]);
      },
      "/v1/conversations": () => ({
        items: stage ? [conversationRecord(TITLE)] : [],
        next_cursor: null,
      }),
      [base]: () => detail(stage ?? "draft"),
      [`${base}/tool-policies`]: () => ({ policies: {}, eligible_no_confirm_tools: [] }),
      [`POST ${base}/workflow-reviews`]: (_url, init) =>
        receipt(record("review", init).activate === true, false),
      [`POST ${base}/workflow-reviews/${RECEIPT}/finalize`]: (_url, init) => {
        record("finalize", init);
        stage = "ran";
        return receipt(true, true);
      },
      [`POST ${base}/cards/${RUN_ONCE}/act`]: (_url, init) => {
        record("run", init);
        stage = "ran";
        return stream([outcome(conversationRecord(TITLE))]);
      },
      [`/v1/executions/${RUN}`]: () => runDetail,
    },
  });
  app.at("/chat/new");
  await app.fill("chat-composer-input", PROMPT);
  await app.click("chat-composer-submit");
  expect(app.seen).toContain("POST /v1/conversations");
  expect(bodies.start?.[0]).toMatchObject({ initial_message: PROMPT });
  app.at(`/chat/${CONVERSATION}`);
  expect(app.text()).toContain(PROMPT);
  expect(app.find("chat-message-0-day")?.querySelector("time")?.getAttribute("datetime")).toBe(
    "2026-11-23",
  );
  const asked = app.find("chat-message-0-time")?.querySelector("time");
  expect(asked?.getAttribute("datetime")).toBe(NOW);
  expect(asked?.textContent?.replace(/\s/g, " ")).toBe(locale === "de" ? "11:00" : "11:00 AM");
  expect(asked?.getAttribute("title")).toContain(locale === "de" ? "MEZ" : "GMT+1");
  expect(app.find("chat-message-1-time")).not.toBeNull();

  expect(app.find("chat-approval")?.textContent).toContain(app.t("chat.decision.saveTitle"));
  expect(app.seen).toContain(`POST ${base}/workflow-reviews`);
  expect(app.dom.window.document.querySelector('[role="dialog"]')).toBeNull();
  expect(app.find("chat-approval-run-now")?.textContent).toBe(app.t("finalRun.runNow"));
  expect(app.find("chat-approval-turn-on")).toBeNull();
  expect(app.find("chat-approval-decline")?.textContent).toBe(app.t("finalRun.notNow"));
  expect(app.find("chat-approval-environment")?.textContent).toBe(app.t("run.environment.prod"));
  expect(app.find("chat-approval-effects")?.textContent).toContain("@gmail");
  expect(app.missingKeys()).toEqual([]);
  await app.click("chat-approval-run-now");
  expect(bodies.review?.at(-1)).toMatchObject({
    elicitation_id: SAVE,
    activate: true,
    grant: { environment: "prod" },
  });
  expect(bodies.finalize?.[0]).toEqual({
    expected_snapshot_digest: DIGEST,
    approval_source: "click",
    start_run: true,
  });
  expect(app.find("chat-approval")).toBeNull();
  expect(bodies.run).toBeUndefined();
  expect(app.find("chat-live-test-result")?.textContent).toContain(
    app.t("chat.liveTest.succeeded"),
  );

  await follow(app, "chat-live-test-run");
  app.at(`/runs/${RUN}`);
  expect(app.text()).toContain(runDetail.result_markdown);
  expect(app.find("run-detail-audit")).toBeNull();
  await app.click("run-detail-technical-toggle");
  expect(app.find("run-detail-audit")?.textContent).toBe(app.t("runs.detail.audit"));
  await follow(app, "run-detail-audit");
  app.at("/audit");
  const search = new URLSearchParams(app.dom.window.location.search);
  expect([...search.values()]).toContain(RUN);
  expect(app.missingKeys()).toEqual([]);
}

isolated("Chat (de) › describe › draft › review › approve the environment › run › audit", () =>
  chatToRun("de"),
);

isolated("Chat (en) › describe › draft › review › approve the environment › run › audit", () =>
  chatToRun("en"),
);

isolated(
  "Chat › turning on in production opens no second run card, only the status line stays",
  async () => {
    let on = false;
    const bodies: unknown[] = [];
    const base = `/v1/conversations/${CONVERSATION}`;
    const turnedOn = () => {
      const saved = detail("ran");
      return {
        ...saved,
        conversation: conversationRecord(TITLE),
        resume_summary: {
          ...saved.resume_summary,
          stage: "workflow_saved",
          live_test: null,
          pending_approval: null,
        },
      };
    };
    const app = await mount(`/chat/${CONVERSATION}`, {
      permissions: [...BASE_PERMISSIONS, "conversation:read", "schedule:read"],
      routes: {
        "/v1/conversations": () => ({ items: [conversationRecord(TITLE)], next_cursor: null }),
        [base]: () => (on ? turnedOn() : detail("draft")),
        [`${base}/tool-policies`]: () => ({ policies: {}, eligible_no_confirm_tools: [] }),
        [`POST ${base}/workflow-reviews`]: () => ({
          ...receipt(false, false),
          run_input_available: false,
        }),
        [`POST ${base}/workflow-reviews/${RECEIPT}/finalize`]: (_url, init) => {
          bodies.push(init?.body ? JSON.parse(String(init.body)) : null);
          on = true;
          return { ...receipt(true, true), run_input_available: false };
        },
        [`/v1/workflows/${WORKFLOW}`]: () => workflow,
        [`/v1/workflows/${WORKFLOW}/automation-status`]: () => ({
          schedules: [
            {
              schedule_id: AUTHORITY,
              state: "authorized",
              ready: true,
              cron: "0 9 * * *",
              timezone: "Europe/Berlin",
              environment: "prod",
              next_run_at: LATER,
            },
          ],
          inbound_hooks: [],
        }),
      },
    });
    expect(app.find("chat-approval-run-now")?.textContent).toBe(app.t("finalRun.turnOnProd"));
    await app.click("chat-approval-run-now");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toMatchObject({ start_run: true });
    await app.settle();
    expect(app.find("chat-automation-ready")).not.toBeNull();
    expect(app.find("chat-live-test-next-step")).toBeNull();
    expect(app.find("chat-preparation-next-step")).toBeNull();
    expect(app.dom.window.document.querySelectorAll('[data-testid="chat-approval"]')).toHaveLength(
      0,
    );
    expect(app.text()).not.toContain(app.t("chat.singleRun.title"));
    expect(app.missingKeys()).toEqual([]);
  },
);

isolated("Chat › ↑ recalls my previous messages and ↓ restores the draft", async () => {
  const base = `/v1/conversations/${CONVERSATION}`;
  const app = await mount(`/chat/${CONVERSATION}`, {
    permissions: [...BASE_PERMISSIONS, "conversation:read"],
    routes: {
      "/v1/conversations": () => ({ items: [conversationRecord(TITLE)], next_cursor: null }),
      [base]: () => ({
        ...detail("ran"),
        messages: [
          textMessage("m1", "user", "First question"),
          textMessage("m2", "assistant", "First answer"),
          textMessage("m3", "user", "Second question"),
        ],
      }),
      [`${base}/tool-policies`]: () => ({ policies: {}, eligible_no_confirm_tools: [] }),
      [`/v1/executions/${RUN}`]: () => runDetail,
    },
  });
  const input = () => app.find("chat-composer-input") as HTMLTextAreaElement | null;
  await app.fill("chat-composer-input", "half typed");
  await app.key("chat-composer-input", "ArrowUp");
  expect(input()?.value).toBe("Second question");
  await app.key("chat-composer-input", "ArrowUp");
  expect(input()?.value).toBe("First question");
  await app.key("chat-composer-input", "ArrowDown");
  await app.key("chat-composer-input", "ArrowDown");
  expect(input()?.value).toBe("half typed");
  await app.key("chat-composer-input", "ArrowUp");
  await app.key("chat-composer-input", "Escape");
  expect(input()?.value).toBe("half typed");
  expect(input()?.getAttribute("aria-keyshortcuts")).toBe("ArrowUp");
});

const REVIEW_CALL = "a7777777-7777-4777-8777-777777777777";
const ACTIVATE_CALL = "a8888888-8888-4888-8888-888888888888";

function toolCall(id: string, tool: string, output: unknown) {
  return {
    id,
    conversation_id: CONVERSATION,
    tool,
    input: { workflow_id: WORKFLOW },
    output,
    approval_required: false,
    created_at: NOW,
    confirmation_state: null,
    approved_at: null,
    outcome: "ok",
  };
}

function creationWithReviewOutputs() {
  const review = {
    kind: "workflow_automation_review",
    workflow_id: WORKFLOW,
    schedules: [],
    inbound_hooks: [],
    saved_change: { environment: "prod", review: { eligible_for_repeated_runs: true } },
  };
  const part = (toolCallId: string, toolName: string, output: unknown) => ({
    type: "dynamic-tool",
    toolName,
    toolCallId,
    state: "output-available",
    input: { workflow_id: WORKFLOW },
    output,
  });
  return {
    ...detail("draft"),
    messages: [
      textMessage("m1", "user", PROMPT),
      {
        id: "m2",
        role: "assistant",
        parts: [
          part(REVIEW_CALL, "review_workflow_automation", { ok: true, data: review }),
          part(ACTIVATE_CALL, "run_workflow", {
            error_code: "workflow_activation_required",
            automation_review: review,
          }),
          { type: "text", text: "The trial worked." },
        ],
        model: null,
        created_at: NOW,
      },
    ],
    created_resources: [
      { kind: "workflow", id: WORKFLOW, name: workflow.name, slug: workflow.slug },
    ],
    tool_calls: [
      toolCall(REVIEW_CALL, "review_workflow_automation", { ok: true, data: review }),
      toolCall(ACTIVATE_CALL, "run_workflow", {
        error_code: "workflow_activation_required",
        automation_review: review,
      }),
      confirmCall(SAVE_CALL, SAVE_QUESTION, "save_workflow_draft"),
    ],
  };
}

isolated(
  "Chat › a creation ends at its one final-run card, never the automation card",
  async () => {
    const base = `/v1/conversations/${CONVERSATION}`;
    const app = await mount(`/chat/${CONVERSATION}`, {
      permissions: [...BASE_PERMISSIONS, "conversation:read"],
      routes: {
        "/v1/conversations": () => ({ items: [conversationRecord(TITLE)], next_cursor: null }),
        [base]: () => creationWithReviewOutputs(),
        [`${base}/tool-policies`]: () => ({ policies: {}, eligible_no_confirm_tools: [] }),
        [`POST ${base}/workflow-reviews`]: () => receipt(false, false),
        [`/v1/workflows/${WORKFLOW}`]: () => workflow,
      },
    });
    expect(app.find("chat-automation-tool")).toBeNull();
    expect(app.dom.window.document.querySelectorAll('[data-testid="chat-approval"]')).toHaveLength(
      1,
    );
    expect(app.find("chat-approval-run-now")?.textContent).toBe(app.t("finalRun.runNow"));
    expect(app.dom.window.document.querySelector('[role="dialog"]')).toBeNull();
    expect(app.missingKeys()).toEqual([]);
  },
);

const FINAL_CARD_CALL = "a9999999-9999-4999-8999-999999999999";

isolated(
  "Chat › a run call that leads to the final card is a quiet step, not a problem",
  async () => {
    const base = `/v1/conversations/${CONVERSATION}`;
    const follows = {
      ok: true,
      data: {
        status: "final_run_card_follows",
        user_action: "final_run_card",
        workflow_id: WORKFLOW,
        draft_version_id: null,
        current_version_id: null,
      },
    };
    const app = await mount(`/chat/${CONVERSATION}`, {
      permissions: [...BASE_PERMISSIONS, "conversation:read"],
      routes: {
        "/v1/conversations": () => ({ items: [conversationRecord(TITLE)], next_cursor: null }),
        [base]: () => ({
          ...detail("draft"),
          messages: [
            textMessage("m1", "user", PROMPT),
            {
              id: "m2",
              role: "assistant",
              parts: [
                {
                  type: "dynamic-tool",
                  toolName: "run_workflow",
                  toolCallId: FINAL_CARD_CALL,
                  state: "output-available",
                  input: { workflow: workflow.slug },
                  output: follows,
                },
                { type: "text", text: "The trial worked." },
              ],
              model: null,
              created_at: NOW,
            },
          ],
          created_resources: [
            { kind: "workflow", id: WORKFLOW, name: workflow.name, slug: workflow.slug },
          ],
          tool_calls: [
            toolCall(FINAL_CARD_CALL, "run_workflow", follows),
            confirmCall(SAVE_CALL, SAVE_QUESTION, "save_workflow_draft"),
          ],
        }),
        [`${base}/tool-policies`]: () => ({ policies: {}, eligible_no_confirm_tools: [] }),
        [`POST ${base}/workflow-reviews`]: () => receipt(false, false),
        [`/v1/workflows/${WORKFLOW}`]: () => workflow,
      },
    });
    expect(app.text()).toContain(app.t("tool.name.runWorkflow.finalCard"));
    expect(app.text()).not.toContain(app.t("chat.steps.problems.one"));
    expect(app.text()).not.toContain(app.t("tool.name.runWorkflow.refused"));
    expect(app.dom.window.document.querySelectorAll('[data-testid="chat-approval"]')).toHaveLength(
      1,
    );
    expect(app.missingKeys()).toEqual([]);
  },
);

async function typeOnFinalCard(reply: string) {
  const base = `/v1/conversations/${CONVERSATION}`;
  const bodies: Record<string, unknown[]> = {};
  const record = (key: string, init?: RequestInit) => {
    bodies[key] = [...(bodies[key] ?? []), init?.body ? JSON.parse(String(init.body)) : null];
  };
  const app = await mount(`/chat/${CONVERSATION}`, {
    permissions: [...BASE_PERMISSIONS, "conversation:read"],
    routes: {
      "/v1/conversations": () => ({ items: [conversationRecord(TITLE)], next_cursor: null }),
      [base]: () => detail("draft"),
      [`${base}/tool-policies`]: () => ({ policies: {}, eligible_no_confirm_tools: [] }),
      [`POST ${base}/workflow-reviews`]: () => receipt(false, false),
      [`POST ${base}/messages`]: (_url, init) => {
        record("messages", init);
        return stream([outcome(conversationRecord(TITLE))]);
      },
      [`POST ${base}/cards/${SAVE}/act`]: (_url, init) => {
        record("act", init);
        return stream([outcome(conversationRecord(TITLE))]);
      },
    },
  });
  expect(app.find("chat-approval")).not.toBeNull();
  await app.fill("chat-composer-input", reply);
  await app.click("chat-composer-submit");
  return bodies;
}

async function retryDeclinedFinalCard(locale: Locale) {
  const base = `/v1/conversations/${CONVERSATION}`;
  const sent: unknown[] = [];
  const declinedCard = {
    ...confirmCall(SAVE_CALL, SAVE_QUESTION, "save_workflow_draft"),
    output: { confirmed: false },
    confirmation_state: "declined",
    outcome: "denied",
  };
  const app = await mount(`/chat/${CONVERSATION}`, {
    locale,
    permissions: [...BASE_PERMISSIONS, "conversation:read"],
    routes: {
      "/v1/conversations": () => ({ items: [conversationRecord(TITLE)], next_cursor: null }),
      [base]: () => ({
        ...detail("ran"),
        conversation: conversationRecord(TITLE),
        messages: [
          textMessage("m1", "user", PROMPT),
          {
            id: "m2",
            role: "assistant",
            parts: [
              {
                type: "tool_call",
                call_id: SAVE_CALL,
                tool: "ask_user_confirm",
                input: declinedCard.input,
              },
              {
                type: "tool_result",
                call_id: SAVE_CALL,
                output: declinedCard.output,
                outcome: "denied",
                confirmation_state: "declined",
              },
            ],
            model: null,
            created_at: NOW,
          },
        ],
        tool_calls: [declinedCard],
        resume_summary: { ...detail("ran").resume_summary, live_test: null },
      }),
      [`${base}/tool-policies`]: () => ({ policies: {}, eligible_no_confirm_tools: [] }),
      [`POST ${base}/messages`]: (_url, init) => {
        sent.push(init?.body ? JSON.parse(String(init.body)) : null);
        return stream([outcome(conversationRecord(TITLE))]);
      },
    },
  });
  expect(app.find("chat-declined")?.textContent).toContain(app.t("chat.declined.save"));
  await app.click("chat-declined-retry");
  expect(sent).toEqual([{ message: app.t("chat.declined.runPrompt") }]);
  expect(sent).not.toContainEqual({ message: app.t("chat.declined.prompt") });
}

for (const locale of ["de", "en"] as const)
  isolated(
    `Chat (${locale}) › try again after not now asks to run, so the final card opens again`,
    () => retryDeclinedFinalCard(locale),
  );

isolated("Chat › a typed yes on the final-run card reaches the final-run path", async () => {
  const bodies = await typeOnFinalCard("ja");
  expect(bodies.act).toBeUndefined();
  expect(bodies.messages).toEqual([{ message: "ja" }]);
});

isolated("Chat › a typed save-only reply on the final-run card goes the same way", async () => {
  const bodies = await typeOnFinalCard("nur speichern");
  expect(bodies.act).toBeUndefined();
  expect(bodies.messages).toEqual([{ message: "nur speichern" }]);
});

isolated("Chat › a typed no still declines the final-run card on the card", async () => {
  const bodies = await typeOnFinalCard("nein");
  expect(bodies.messages).toBeUndefined();
  expect(bodies.act).toEqual([{ action: "answer", output: { confirmed: false } }]);
});
