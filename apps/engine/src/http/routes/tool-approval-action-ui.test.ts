import { expect, test } from "bun:test";
import { APPROVAL_CLASS_OF_TOOL } from "@shared/approval-classes.ts";
import { ACTION_PHRASES, actionPhrase } from "@shared/i18n/action-phrases.ts";
import { DEVICE_TOOL_SPECS } from "../../conversations/core/device-tools/catalog.ts";
import { ruleTargetLabel } from "../../identity/core/approval-change.ts";
import type { ApprovalAction, ApprovalPortalView } from "../../tools/index.ts";
import { approvalCopy } from "./tool-approval-copy.ts";
import {
  APPROVAL_CLASSES_HREF,
  ASK_FIRST_HREF,
  approvalReason,
  buildApprovalDecisionHtml,
  decidedResult,
  decisionResultPage,
  WORKSPACE_APPROVALS_HREF,
} from "./tool-approval-ui.ts";

const CONNECTOR_ID = "00000000-0000-4000-8000-000000000011";

const deleteConnector: ApprovalAction = {
  reason: "write_gate",
  approval_class: "delete_revoke",
  environment_bound: false,
  target: {
    kind: "connector",
    id: CONNECTOR_ID,
    name: "GitHub QA Dispatch",
    slug: "github-qa-dispatch",
    environment: "prod",
  },
  inputs: [{ key: "id", value: CONNECTOR_ID }],
  omitted_inputs: 0,
};

const view = (tool: string, action: ApprovalAction): ApprovalPortalView => ({
  approval_id: "never-render-the-handle",
  tenant_id: "tenant",
  tool,
  workflow_slug: null,
  surface: "mcp",
  execution_mode: null,
  expires_at: new Date("2026-12-04T09:02:02Z"),
  state: "pending",
  requester: { kind: "user", id: "user-1", label: "owner@example.test" },
  preview: { would_write: [], action },
});

const render = (target: ApprovalPortalView, locale: "de" | "en") =>
  buildApprovalDecisionHtml(
    target,
    "grant",
    { email: "owner@example.test", user_id: "user-1" },
    "csrf",
    {
      locale,
      scheme: null,
    },
  );

const visible = (html: string) =>
  html
    .replace(/<details[\s\S]*?<\/details>/g, " ")
    .replace(/<head[\s\S]*?<\/head>/g, " ")
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

for (const locale of ["de", "en"] as const) {
  test(`${locale} a gated delete names the action, the connector, its environment and the setting`, () => {
    const copy = approvalCopy(locale);
    const html = render(view("delete_connector", deleteConnector), locale);
    const text = visible(html);
    expect(html).toContain(
      `${actionPhrase("delete_connector", "GitHub QA Dispatch", locale)}?</h1>`,
    );
    expect(text).not.toContain("delete_connector");
    expect(text).not.toContain(CONNECTOR_ID);
    expect(html).toContain("delete_connector");
    expect(html).toContain(CONNECTOR_ID);
    expect(text).toContain("GitHub QA Dispatch (github-qa-dispatch)");
    expect(text).toContain(copy.prod);
    expect(html).toContain(
      copy.reasonClassAsk.replace("{kind}", copy.approvalClasses.delete_revoke),
    );
    expect(html).toContain(`href="${APPROVAL_CLASSES_HREF}"`);
    expect(text).not.toContain(copy.unknownEffect);
    expect(text).not.toContain(copy.unspecified);
    expect(text.split(" ").length).toBeLessThanOrEqual(120);
  });

  test(`${locale} a workspace change without environment reads as workspace-wide and links the setting`, () => {
    const copy = approvalCopy(locale);
    const html = render(
      view("save_task", {
        reason: "write_gate",
        approval_class: "subkit_changes",
        environment_bound: false,
        target: null,
        inputs: [{ key: "name", value: "Morning digest" }],
        omitted_inputs: 2,
      }),
      locale,
    );
    const text = visible(html);
    expect(text).toContain(copy.workspaceWide);
    expect(text).toContain("Morning digest");
    expect(html).toContain(copy.inputsOmitted.replace("{count}", "2"));
    expect(html).toContain(`href="${APPROVAL_CLASSES_HREF}"`);
    expect(html).toContain(
      copy.reasonClassAsk.replace("{kind}", copy.approvalClasses.subkit_changes),
    );
    expect(html).toContain(`${actionPhrase("save_task", null, locale)}?</h1>`);
  });
}

test("each recorded reason explains itself and links only the setting that controls it", () => {
  const copy = approvalCopy("en");
  const base: ApprovalAction = { ...deleteConnector, approval_class: null, target: null };
  expect(approvalReason("call_connector", { ...base, reason: "ask_before_writing" }, copy)).toEqual(
    {
      text: copy.reasonAskFirst,
      link: { href: ASK_FIRST_HREF, label: copy.openAskFirst },
    },
  );
  expect(approvalReason("call_connector", { ...base, reason: "write_gate" }, copy).text).toBe(
    copy.reasonExternalDefault,
  );
  expect(approvalReason("save_task", { ...base, reason: "write_gate" }, copy).text).toBe(
    copy.reasonWriteGate,
  );
  expect(
    approvalReason("call_connector", { ...base, reason: "workspace_external_rule" }, copy).link
      ?.href,
  ).toBe(WORKSPACE_APPROVALS_HREF);
  expect(WORKSPACE_APPROVALS_HREF).toBe("/cockpit/settings?area=rules");
  expect(APPROVAL_CLASSES_HREF).toBe("/cockpit/settings?area=rules#approval-classes");
  expect(approvalReason("call_connector", { ...base, reason: "inline_credential" }, copy)).toEqual({
    text: copy.reasonCredential,
    link: null,
  });
  expect(
    approvalReason("create_api_key", { ...base, approval_class: "credentials" }, copy),
  ).toEqual({
    text: copy.reasonClassFixed.replace("{kind}", copy.approvalClasses.credentials),
    link: null,
  });
});

test("a switchable kind names itself and links the approval settings; a fixed kind links nothing", () => {
  for (const locale of ["de", "en"] as const) {
    const copy = approvalCopy(locale);
    const gate: ApprovalAction = { ...deleteConnector, approval_class: null, reason: "write_gate" };
    for (const kind of [
      "subkit_changes",
      "sign_in",
      "connector_changes",
      "settings_rights",
      "runs",
      "delete_revoke",
    ] as const)
      expect(approvalReason("any_tool", { ...gate, approval_class: kind }, copy)).toEqual({
        text: copy.reasonClassAsk.replace("{kind}", copy.approvalClasses[kind]),
        link: { href: APPROVAL_CLASSES_HREF, label: copy.openClassSetting },
      });
    for (const kind of ["credentials", "device_sensitive"] as const)
      for (const reason of ["write_gate", "ask_before_writing", "inline_credential"] as const)
        expect(approvalReason("any_tool", { ...gate, reason, approval_class: kind }, copy)).toEqual(
          {
            text: copy.reasonClassFixed.replace("{kind}", copy.approvalClasses[kind]),
            link: null,
          },
        );
    expect(approvalReason("save_task", gate, copy)).toEqual({
      text: copy.reasonWriteGate,
      link: null,
    });
    expect(
      approvalReason(
        "save_task",
        { ...gate, approval_class: "subkit_changes", reason: "ask_before_writing" },
        copy,
      ).link?.href,
    ).toBe(ASK_FIRST_HREF);
  }
});

test("an external MCP tool explains the missing allow rule, never the fixed rail", () => {
  for (const locale of ["de", "en"] as const) {
    const copy = approvalCopy(locale);
    const html = render(
      view("mcp_finanz-mail__send_mail", {
        reason: "write_gate",
        approval_class: null,
        environment_bound: true,
        target: {
          kind: "connector",
          id: CONNECTOR_ID,
          name: "Finanz Mail",
          slug: "finanz-mail",
          environment: "prod",
        },
        inputs: [],
        omitted_inputs: 3,
      }),
      locale,
    );
    expect(html).toContain(copy.reasonExternalDefault);
    expect(html).not.toContain(copy.reasonClassFixed.split("{kind}")[1] ?? "");
    expect(html).not.toContain(copy.workspaceWide);
    expect(visible(html)).toContain(copy.prod);
    expect(html).toContain(`href="${WORKSPACE_APPROVALS_HREF}"`);
  }
});

test("approvals recorded before the action summary keep the cautious unknown-effect note", () => {
  const copy = approvalCopy("de");
  const html = buildApprovalDecisionHtml(
    { ...view("delete_connector", deleteConnector), preview: { would_write: [] } },
    "grant",
    { email: "owner@example.test" },
    "csrf",
    { locale: "de", scheme: null },
  );
  expect(visible(html)).toContain(copy.unknownEffect);
  expect(visible(html)).toContain(copy.title);
});

test("input values are escaped and never executed", () => {
  const html = render(
    view("update_connector", {
      ...deleteConnector,
      approval_class: null,
      inputs: [{ key: "name", value: "<script>alert(1)</script>" }],
    }),
    "en",
  );
  expect(html).not.toContain("<script>alert(1)</script>");
  expect(html).toContain("&lt;script&gt;");
});

test("Egress approval explains disclosure and links to the deciding rule", () => {
  const reason = approvalReason(
    "call_connector",
    {
      reason: "workspace_external_rule",
      approval_class: null,
      environment_bound: true,
      target: null,
      inputs: [],
      omitted_inputs: 0,
      confirmation_reason: {
        class: "egress",
        rule_id: "egress:workspace:*:*",
        scope: "workspace",
        change_url: "/cockpit/settings?area=rules&rule_id=egress%3Aworkspace%3A*%3A*",
      },
    },
    approvalCopy("en"),
  );
  expect(reason.text).toContain("AI client");
  expect(reason.text).not.toContain("Egress");
  expect(reason.link?.href).toBe("/cockpit/settings?area=rules&rule_id=egress%3Aworkspace%3A*%3A*");
});

test("PROJ-10 AC-4: a workflow run that asks links its Run row in both languages", () => {
  for (const locale of ["en", "de"] as const) {
    const copy = approvalCopy(locale);
    const reason = approvalReason(
      "wf_weekly_mail",
      {
        ...deleteConnector,
        approval_class: null,
        target: null,
        reason: "held_writes",
        confirmation_reason: {
          class: "run",
          rule_id: "00000000-0000-4000-8000-0000000000a1",
          scope: "workflow",
          change_url: "/cockpit/settings?area=rules&rule_id=00000000-0000-4000-8000-0000000000a1",
        },
      },
      copy,
    );
    expect(reason).toEqual({
      text: copy.reasonHeldWrites,
      link: {
        href: "/cockpit/settings?area=rules&rule_id=00000000-0000-4000-8000-0000000000a1",
        label: copy.openRunRule,
      },
    });
    expect(copy.openRunRule.length).toBeGreaterThan(0);
  }
  expect(approvalCopy("de").openRunRule).not.toBe(approvalCopy("en").openRunRule);
});

test("no approval page shows a technical tool name outside the details", () => {
  const tools = [
    ...Object.keys(APPROVAL_CLASS_OF_TOOL),
    "call_connector",
    "probe_connector",
    "run_workflow",
    "run_task",
    "wf_weekly-mail",
    "mcp_team-mail__send_mail",
    "a_tool_nobody_named_yet",
    "workspace_approval_change",
    ...DEVICE_TOOL_SPECS.map((spec) => spec.name),
  ];
  for (const locale of ["de", "en"] as const)
    for (const tool of tools)
      for (const target of [deleteConnector.target, null]) {
        const request = view(tool, {
          ...deleteConnector,
          target,
          inputs: [{ key: "skill_id", value: CONNECTOR_ID }],
        });
        const look = { locale, scheme: null };
        const pages = [
          render(request, locale),
          decisionResultPage(look, decidedResult(request, look, "approve", { resumed: false }))
            .html,
          decisionResultPage(look, decidedResult(request, look, "decline", { resumed: false }))
            .html,
        ];
        for (const html of pages) expect(visible(html)).not.toMatch(/(?:wf|mcp)_|[a-z]_[a-z]/);
      }
});

test("every device action has its own words", () => {
  expect(
    DEVICE_TOOL_SPECS.map((spec) => spec.name).filter(
      (name) => !Object.hasOwn(ACTION_PHRASES, name),
    ),
  ).toEqual([]);
});

test("a proposed rule change reads in plain words on its page and after the decision", () => {
  const request: ApprovalPortalView = {
    ...view("workspace_approval_change", deleteConnector),
    preview: {
      would_write: [],
      approval_change: {
        change: {
          kind: "rules",
          base_revision: 1,
          next: [],
          adopt: [],
          changes: [
            {
              rule_id: `egress:http:${CONNECTOR_ID}:*`,
              class: "egress",
              area: "http",
              connector_id: CONNECTOR_ID,
              operation: null,
              from: "default",
              to: "allow",
            },
          ],
        },
        summary: "summary",
        proposed_by: { id: "user", label: "admin@example.test" },
        proposed_via: "mcp",
        labels: {
          [`egress:http:${CONNECTOR_ID}:*`]: ruleTargetLabel(
            { area: "http", connector_id: CONNECTOR_ID, operation: null, class: "egress" },
            new Map([[CONNECTOR_ID, "Alpha Mail"]]),
          ),
        },
      },
    } as unknown as ApprovalPortalView["preview"],
  };
  const look = { locale: "de", scheme: null } as const;
  const words = approvalCopy("de").ruleChange;
  expect(visible(render(request, "de"))).toContain(
    `${words.dataForClients} · Alpha Mail : ${words.modes.default} → ${words.modes.allow}`,
  );
  expect(decidedResult(request, look, "decline", { resumed: false }).sentence).toBe(
    actionPhrase("workspace_approval_change", null, "de"),
  );
});

test("the deadline is shown in the time zone of the workspace, without seconds", () => {
  const html = buildApprovalDecisionHtml(
    view("delete_connector", deleteConnector),
    "grant",
    { email: "owner@example.test", time_zone: "Europe/Berlin" },
    "csrf",
    { locale: "de", scheme: null },
  );
  expect(visible(html)).toContain("4. Dezember 2026 um 10:02 MEZ");
});
