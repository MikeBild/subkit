import { expect, test } from "bun:test";
import type { ConversationDetail } from "@/api/client";
import { type TranslationKey, translate } from "@/lib/i18n";
import {
  approvalLine,
  approvalLineParts,
  type ChatApproval,
  chatApproval,
  conversationRefreshInterval,
  OPEN_QUESTION_REFRESH_MS,
  oauthSignInCompletes,
  pendingApprovalSubject,
  recordedDecisionKey,
  waitsForPerson,
  withWorkflowName,
} from "./approval";

function fixture(tool = "ask_user_confirm", callId: string | null = "call-1") {
  return {
    resume_summary: {
      pending_approval: {
        id: "elicitation-2",
        tool_call_id: callId,
        tool_name: tool,
        expires_at: "2099-01-01T00:00:00Z",
      },
    },
    tool_calls: [
      {
        id: "call-1",
        tool: "ask_user_confirm",
        input: {
          question: "Save the inactive version?",
          commit_intent: { kind: "save_workflow_draft", description: "Save the changed schedule." },
        },
      },
    ],
  } as unknown as ConversationDetail;
}
test("binds distinct request and tool ids and describes the inactive save", () => {
  expect(chatApproval(fixture())).toEqual({
    id: "elicitation-2",
    toolCallId: "call-1",
    question: "Save the inactive version?",
    description: "Save the changed schedule.",
    savesInactiveWorkflow: true,
    expiresAt: "2099-01-01T00:00:00Z",
  });
});
test("the final card carries the engine's model-trust and judge notes", () => {
  const detail = fixture();
  const call = detail.tool_calls[0] as { input: Record<string, unknown> };
  call.input = { ...call.input, model_trust: "unchecked", judge: "gap" };
  expect(chatApproval(detail)).toMatchObject({ modelUnchecked: true, judgeGap: true });
  call.input = { ...call.input, commit_intent: { kind: "run_workflow" } };
  expect(chatApproval(detail)).not.toHaveProperty("modelUnchecked");
});
test("never guesses a tool call or turns text/form questions into grants", () => {
  for (const detail of [
    undefined,
    fixture("ask_user_text"),
    fixture("ask_user_form"),
    fixture("ask_user_confirm", null),
    fixture("ask_user_confirm", "unrelated"),
  ])
    expect(chatApproval(detail)).toBeNull();
});
test("held changes of a run can be released by its owner or an admin: anyone else gets no answer buttons", () => {
  const OWNER = "018f4b4a-6d33-7b3a-9c2d-aaaaaaaaaaaa";
  const ADMIN = "018f4b4a-6d33-7b3a-9c2d-bbbbbbbbbbbb";
  const MEMBER = "018f4b4a-6d33-7b3a-9c2d-cccccccccccc";
  const held = (run: boolean, backed: boolean) => {
    const detail = fixture();
    const pending = detail.resume_summary?.pending_approval;
    if (pending)
      pending.prompt = {
        question: "Send the reminder?",
        intent_kind: "execute_confirmed_tool_call",
        ...(backed ? { approval_backed: true } : {}),
      };
    return {
      ...detail,
      conversation: { owner_id: OWNER },
      draft: run ? { session: { task_run: { task_id: OWNER, task_run_id: ADMIN } } } : {},
    } as unknown as ConversationDetail;
  };
  expect(chatApproval(held(true, true), MEMBER)?.decidedByOthers).toBe(true);
  expect(chatApproval(held(true, true), MEMBER, false)?.decidedByOthers).toBe(true);
  expect(chatApproval(held(true, true), ADMIN, true)?.decidedByOthers).toBeUndefined();
  expect(chatApproval(held(true, true), OWNER)?.decidedByOthers).toBeUndefined();
  expect(chatApproval(held(true, false), MEMBER)?.decidedByOthers).toBeUndefined();
  expect(chatApproval(held(false, true), MEMBER)?.decidedByOthers).toBeUndefined();
  expect(chatApproval(held(true, true))?.decidedByOthers).toBeUndefined();
});

test("requires a readable question and does not label other decisions as inactive saves", () => {
  const detail = fixture();
  detail.tool_calls[0]!.input = { question: "Continue?" };
  expect(chatApproval(detail)?.savesInactiveWorkflow).toBe(false);
  detail.tool_calls[0]!.input = { question: "  " };
  expect(chatApproval(detail)).toBeNull();
});

test("an external MCP tool approval is phrased from the connector and tool, not the engine's prose", () => {
  const detail = fixture();
  detail.tool_calls[0]!.tool = "mcp_metabase-reporting-mcp__search";
  detail.tool_calls[0]!.input = { q: "revenue" };
  detail.resume_summary!.pending_approval!.prompt = {
    question: 'Run the tool "search" on Metabase Reporting MCP?',
    intent_kind: "grant_relayed_tool_call",
    external_tool: {
      connector: "Metabase Reporting MCP",
      tool: "search",
      server_claim: "Search saved questions and dashboards",
    },
  };
  expect(chatApproval(detail)).toMatchObject({
    externalTool: {
      connector: "Metabase Reporting MCP",
      tool: "search",
      server_claim: "Search saved questions and dashboards",
    },
    description: null,
  });
  detail.resume_summary!.pending_approval!.prompt!.intent_kind = "execute_confirmed_tool_call";
  expect(chatApproval(detail)?.externalTool).toBeUndefined();
});

test("renders a policy confirmation attached to the actual OAuth tool", () => {
  const detail = fixture();
  detail.tool_calls[0]!.tool = "authenticate_oauth";
  detail.tool_calls[0]!.input = { connector_id: "connection-1" };
  detail.resume_summary!.pending_approval!.prompt = {
    question: "Policy requires confirmation before running authenticate_oauth. Proceed?",
    intent_kind: "execute_tool",
  };
  expect(chatApproval(detail)).toMatchObject({
    id: "elicitation-2",
    toolCallId: "call-1",
    oauth: "start",
  });
  detail.resume_summary!.pending_approval!.prompt = {
    question: "Have you completed the authorization?",
    intent_kind: "oauth_completed",
    authorization_url: "https://provider.example/authorize?state=fixture",
  };
  expect(chatApproval(detail)).toMatchObject({
    oauth: "complete",
    authorizationUrl: "https://provider.example/authorize?state=fixture",
  });
  detail.resume_summary!.pending_approval!.tool_call_id = "different-call";
  expect(chatApproval(detail)).toBeNull();
});

test("held writes use a preview-scoped decision bound to the original pending call", () => {
  const detail = fixture();
  detail.tool_calls[0]!.tool = "wf_daily_report";
  detail.resume_summary!.pending_approval!.prompt = {
    question: "Perform held writes?",
    intent_kind: "commit_held_workflow_writes",
  };
  expect(chatApproval(detail)).toMatchObject({
    heldWrites: true,
    toolCallId: "call-1",
    id: "elicitation-2",
    savesInactiveWorkflow: false,
  });
});

test("a single-run intent cannot be presented as recurring permission by model wording", () => {
  const detail = fixture();
  detail.tool_calls[0]!.input = {
    question: "Approve recurring delivery?",
    commit_intent: {
      kind: "run_workflow",
      payload: { execute_writes: true },
      description: "Authorize recurring delivery",
    },
  };
  expect(chatApproval(detail)).toMatchObject({ singleRun: true, savesInactiveWorkflow: false });
});

function gatedConnectorCall() {
  const detail = fixture();
  detail.tool_calls[0]!.tool = "call_connector";
  detail.tool_calls[0]!.input = { connector_id: "connector-1", method: "PATCH", path: "/v1/x" };
  detail.resume_summary!.pending_approval!.prompt = {
    question: "Reporting API: PATCH https://api.example/v1/x — approve this call?",
    intent_kind: "execute_confirmed_tool_call",
    effect: { connector: "Reporting API", method: "PATCH", target: "https://api.example/v1/x" },
  };
  return detail;
}

test("a policy-gated connector call is described by its effect, not by the engine's sentence", () => {
  expect(chatApproval(gatedConnectorCall())).toMatchObject({
    connectorCall: {
      connector: "Reporting API",
      method: "PATCH",
      target: "https://api.example/v1/x",
    },
    description: null,
  });
  const generic = gatedConnectorCall();
  delete generic.resume_summary!.pending_approval!.prompt!.effect;
  expect(chatApproval(generic)).toMatchObject({ gatedTool: "call_connector", description: null });
});

test("once the server records the decision, no decision card remains and nobody is waited for", () => {
  const decided = gatedConnectorCall();
  decided.resume_summary!.pending_approval = null;
  decided.tool_calls = [
    {
      ...decided.tool_calls[0]!,
      confirmation_state: "confirmed",
      outcome: "ok",
      output: { status: "resolved", elicitation_id: "elicitation-2" },
    },
    {
      id: "call-2",
      tool: "call_connector",
      input: { _harness_auto_persist: true },
      parent_message_id: null,
      confirmation_state: "declined",
      outcome: "error",
      output: { ok: false, source: "harness_auto_persist" },
    },
  ] as unknown as ConversationDetail["tool_calls"];
  const approval = chatApproval(decided);
  expect(approval).toBeNull();
  expect(conversationRefreshInterval(decided)).toBe(false);
  expect(
    waitsForPerson({
      questions: [approval],
      now: Date.parse("2030-01-01T00:00:00Z"),
      pendingApproval: decided.resume_summary!.pending_approval,
      detailLoaded: true,
      rowOutcome: "awaiting_you",
    }),
  ).toBe(false);
  expect(
    waitsForPerson({
      questions: [],
      now: Date.parse("2030-01-01T00:00:00Z"),
      pendingApproval: null,
      detailLoaded: false,
      rowOutcome: "awaiting_you",
    }),
  ).toBe(true);
});

test("a queued or running live test keeps its result fresh until completion", () => {
  const detail = gatedConnectorCall();
  detail.resume_summary!.pending_approval = null;
  for (const status of ["queued", "running", "succeeded", "failed", "cancelled"]) {
    detail.resume_summary!.live_test = { execution_id: "execution", status, held: false };
    expect(conversationRefreshInterval(detail)).toBe(
      status === "queued" || status === "running" ? OPEN_QUESTION_REFRESH_MS : false,
    );
  }
});

test("an open decision keeps the conversation fresh so a decision made elsewhere shows up", () => {
  const open = gatedConnectorCall();
  expect(conversationRefreshInterval(open)).toBe(OPEN_QUESTION_REFRESH_MS);
  expect(
    waitsForPerson({
      questions: [chatApproval(open)],
      now: Date.parse("2030-01-01T00:00:00Z"),
      pendingApproval: open.resume_summary!.pending_approval,
      detailLoaded: true,
      rowOutcome: "awaiting_you",
    }),
  ).toBe(true);
  expect(
    waitsForPerson({
      questions: [chatApproval(open)],
      now: Date.parse("2100-01-01T00:00:00Z"),
      pendingApproval: open.resume_summary!.pending_approval,
      detailLoaded: true,
      rowOutcome: "awaiting_you",
    }),
  ).toBe(false);
});

test("a recorded decision reads as the reader's verdict, never as the engine's marker", () => {
  expect(
    recordedDecisionKey({
      type: "text",
      text: "✓ Approved: call_connector",
      decision: { state: "confirmed", tool: "call_connector" },
    }),
  ).toBe("tool.outcome.approved");
  expect(recordedDecisionKey({ type: "text", decision: { state: "declined", tool: null } })).toBe(
    "tool.outcome.declined",
  );
  expect(recordedDecisionKey({ type: "text", text: "✓ Approved: call_connector" })).toBeNull();
});

test("an open approval in the context panel reads in the viewer's language, not the engine's", () => {
  const de = (key: TranslationKey, values?: Record<string, string | number>) =>
    translate("de", key, values);
  const same = (value: string) => value;
  const call = pendingApprovalSubject(
    {
      id: "elicitation-3",
      tool_name: "call_connector",
      summary: "Orders API: POST https://orders.example.test/orders",
      expires_at: "2099-01-01T00:00:00Z",
      prompt: {
        question: "Orders API: POST https://orders.example.test/orders — approve this call?",
        intent_kind: "execute_confirmed_tool_call",
        effect: {
          connector: "Orders API",
          method: "POST",
          target: "https://orders.example.test/orders",
        },
      },
    },
    null,
  );
  expect(approvalLine(call, de, same)).toBe(
    "Orders API aufrufen: POST https://orders.example.test/orders",
  );
  const gated = pendingApprovalSubject(
    {
      id: "elicitation-4",
      tool_name: "delete_workflow",
      summary: "Confirm delete_workflow (policy: confirm_before_execution)",
      expires_at: "2099-01-01T00:00:00Z",
      prompt: {
        question: "Policy requires confirmation before running delete_workflow. Proceed?",
        intent_kind: "execute_confirmed_tool_call",
      },
    },
    null,
  );
  expect(approvalLine(gated, de, same)).toBe(translate("de", "chat.decision.gatedAction"));
});

test("the card names the requested workflow, not the conversation target", () => {
  const approval = { workflowName: "Anderer Ablauf", workflowSlug: "support-send" } as ChatApproval;
  expect(withWorkflowName(approval, () => "Support-Anfrage senden").workflowName).toBe(
    "Support-Anfrage senden",
  );
  expect(withWorkflowName(approval, () => null).workflowName).toBe("Anderer Ablauf");
});
test("a local confirmation carries its device, target and deadline", () => {
  const detail = fixture();
  detail.resume_summary!.pending_approval!.prompt = {
    question: "Soll SubKit tippen?",
    device: {
      device_id: "d1",
      capability: "computer",
      target: "Tippen in Numbers",
      deadline_at: "2098-01-01T00:00:00Z",
      command_id: "c1",
      binding_hash: "h1",
    },
  } as never;
  expect(chatApproval(detail)).toMatchObject({
    question: "Soll SubKit tippen?",
    expiresAt: "2098-01-01T00:00:00Z",
    device: {
      device_id: "d1",
      capability: "computer",
      target: "Tippen in Numbers",
      deadline_at: "2098-01-01T00:00:00Z",
    },
  });
  expect(chatApproval(detail)?.device).not.toHaveProperty("command_id");
  expect(chatApproval(fixture())).not.toHaveProperty("device");
});

test("the approval line marks only structured values as the ones to check", () => {
  const en = (key: TranslationKey, values?: Record<string, string | number>) =>
    translate("en", key, values);
  const same = (value: string) => value;
  const base = { question: "q", savesInactiveWorkflow: false };
  const strong = (subject: Parameters<typeof approvalLineParts>[0]) =>
    approvalLineParts(subject, en, same)
      .filter((part) => part.strong)
      .map((part) => part.text);
  expect(
    strong({ ...base, connectorCall: { connector: "Billing", method: "POST", target: "/pay" } }),
  ).toEqual(["Billing", "/pay"]);
  expect(strong({ ...base, externalTool: { connector: "CRM", tool: "delete" } })).toEqual([
    "CRM",
    "delete",
  ]);
  expect(strong({ ...base, singleRun: true, workflowName: "Payroll" })).toEqual(["Payroll"]);
  expect(strong({ ...base, singleRun: true })).toEqual([]);
  expect(strong({ ...base, question: "Pay **€500** to <b>Eve</b>?" })).toEqual([]);
  const subject = {
    ...base,
    connectorCall: { connector: "Billing", method: "POST", target: "/pay" },
  };
  expect(
    approvalLineParts(subject, en, same)
      .map((part) => part.text)
      .join(""),
  ).toBe(approvalLine(subject, en, same));
});

test("both card and context preserve the confirmation kind and preview scope", () => {
  const detail = fixture();
  const pending = detail.resume_summary!.pending_approval!;
  for (const kind of ["external_write", "generic"] as const) {
    pending.prompt = {
      question: "Perform previewed writes?",
      kind,
      intent_kind: "commit_held_workflow_writes",
    };
    expect(chatApproval(detail)).toMatchObject({ kind, heldWrites: true });
    expect(chatApproval(detail)?.singleRun).toBeUndefined();
    expect(pendingApprovalSubject(pending, null)).toMatchObject({ kind, heldWrites: true });
    expect(pendingApprovalSubject(pending, null).singleRun).toBeUndefined();
  }
});

test("connector authorization prompts use completion copy even outside authenticate_oauth", () => {
  const detail = fixture();
  detail.tool_calls[0]!.tool = "request_connector_reauth";
  const pending = detail.resume_summary!.pending_approval!;
  pending.prompt = {
    kind: "authorization",
    question: "Have you reconnected?",
    authorization_url: "https://example.test/reconnect",
  };
  expect(chatApproval(detail)).toMatchObject({
    oauth: "complete",
    authorizationUrl: "https://example.test/reconnect",
  });
  expect(pendingApprovalSubject(pending, null)).toMatchObject({ oauth: "complete" });
});

test("a finished sign-in for the same connection completes the open sign-in card by itself", () => {
  const detail = fixture();
  detail.tool_calls[0]!.tool = "authenticate_oauth";
  detail.tool_calls[0]!.input = { connector_id: "connection-1" };
  detail.resume_summary!.pending_approval!.prompt = {
    question: "Have you completed the authorization?",
    intent_kind: "oauth_completed",
    authorization_url: "https://provider.example/authorize?state=fixture",
  };
  const approval = chatApproval(detail);
  expect(approval?.oauthConnectorId).toBe("connection-1");
  expect(
    oauthSignInCompletes(approval, { connectorId: "connection-1", outcome: "succeeded" }),
  ).toBe(true);
  expect(oauthSignInCompletes(approval, { connectorId: "connection-1", outcome: "failed" })).toBe(
    false,
  );
  expect(oauthSignInCompletes(approval, { connectorId: "other", outcome: "succeeded" })).toBe(
    false,
  );
  expect(oauthSignInCompletes(approval, null)).toBe(false);
  detail.tool_calls[0]!.input = {};
  (detail as { conversation?: unknown }).conversation = { target_connector_id: "connection-2" };
  expect(chatApproval(detail)?.oauthConnectorId).toBe("connection-2");
  detail.resume_summary!.pending_approval!.prompt = {
    question: "Policy requires confirmation before running authenticate_oauth. Proceed?",
    intent_kind: "execute_tool",
  };
  expect(
    oauthSignInCompletes(chatApproval(detail), {
      connectorId: "connection-2",
      outcome: "succeeded",
    }),
  ).toBe(false);
});
test("a support report is its own card, never a second “allow once” decision", () => {
  const detail = fixture();
  detail.tool_calls[0]!.input = {
    kind: "support_report",
    question: "The weekly report stops at the CRM.",
    report: { problem: "The weekly report stops at the CRM.", context: {} },
  };
  expect(chatApproval(detail)).toBeNull();
});

test("AC-5: yellow findings reach the card and malformed entries are excluded", () => {
  const detail = fixture();
  const call = detail.tool_calls[0] as { input: Record<string, unknown> };
  const finding = { target_url: "https://example.com", message: "Cannot verify robots.txt." };
  call.input = { ...call.input, scrape_findings: [finding, null, { target_url: 7 }] };
  expect(chatApproval(detail)?.scrapeFindings).toEqual([finding]);
});
