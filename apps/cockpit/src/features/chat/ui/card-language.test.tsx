import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { render } from "@/components/cockpit/patterns/test-utils";
import type { Locale } from "@/lib/i18n";
import type { ChatApproval } from "../model/approval";
import type { ChatChoice } from "../model/choice";
import type { ChatForm } from "../model/form";
import type { ChatSensitivePreview } from "../model/preview-cards";
import { SUPPORT_PHASES } from "../model/support";
import type { ChatSensitiveTestRun } from "../model/test-run";
import { ChatApprovalCard } from "./approval-card";
import { ChatChoiceCard } from "./choice-card";
import { ChatFormCard } from "./form-card";
import { ChatReauthCard } from "./reauth-card";
import { RunApprovalCardView } from "./run-approval-card";
import { ChatRunResultView } from "./run-result-card";
import { ChatSensitivePreviewCard } from "./sensitive-preview-card";
import { SupportCard } from "./support-card";
import { ChatTestRunCard } from "./test-run-card";

const LATER = "2030-01-01T00:00:00Z";
const DEVICE = "d1111111-1111-4111-8111-111111111111";

const RAW_WORDS =
  /\b(ok|denied|declined|timeout|schema_only|redacted_fixture|person_verified|true|false|null|undefined)\b/;
const ENGLISH_WORDS =
  /\b(the|and|with|your|save|cancel|approve|decline|steps?|send|copy|show|hide|done|enable|report|confirm|reply|change|sent|rows?|of|open|waiting|retry|failed|passed|held|succeeded|pending|running|partial|cancelled|expired)\b/i;
const IDENTIFIER = /\b[a-z]+_[a-z_]+\b|\b[a-z]+[A-Z][a-zA-Z]+\b/;

const approval: ChatApproval = {
  id: "approval",
  toolCallId: "call",
  question: "Q-APPROVE",
  description: null,
  savesInactiveWorkflow: false,
  expiresAt: LATER,
};

const choice: ChatChoice = {
  id: "choice",
  toolCallId: "call",
  question: "Q-CHOICE",
  options: [
    { value: "a", label: "L-ONE" },
    { value: "b", label: "L-TWO", description: "D-TWO" },
  ],
  expiresAt: LATER,
  multiple: false,
  min: 1,
  max: 1,
};

const form: ChatForm = {
  id: "form",
  toolCallId: "call",
  question: "Q-FORM",
  expiresAt: LATER,
  fields: [
    { name: "recipient_email", label: "recipient_email", type: "text", required: true },
    { name: "token", label: "token", type: "password", sensitive: true },
  ],
};

const preview: ChatSensitivePreview = {
  passed: true,
  stage: "schema_only",
  steps: 3,
  expressions: 4,
  compileErrors: 0,
  requestsHeld: true,
  saveRequired: false,
  workflow: { id: "wf-1", label: "W-LABEL" },
};

const testRun: ChatSensitiveTestRun = {
  succeeded: false,
  warned: false,
  steps: { total: 4, succeeded: 2, failed: 1, held: 1, skipped: 0, acceptedErrors: 0 },
  reads: [{ step: "S-READ", items: 120, complete: false }],
  checks: "passed",
  executionId: null,
};

const runDetail = {
  status: "succeeded",
  started_at: "2026-03-02T08:00:00.000Z",
  finished_at: "2026-03-02T08:00:02.000Z",
  outcome: { steps: { succeeded: 1, total: 1 } },
  record_links: [
    { label: "R-1", url: "https://x.example/1", connector: "linear", connector_name: "N-LINEAR" },
  ],
};

const noop = () => {};

function support(phase: (typeof SUPPORT_PHASES)[number]) {
  return (
    <SupportCard
      phase={phase}
      problem="P-PROBLEM"
      editing={false}
      chips={{ context: ["C-CONTEXT"], lastError: "timeout", diagnostics: true, screenshot: true }}
      reply={phase === "answered" ? { text: "R-REPLY", at: null } : null}
      onType={noop}
      onToggle={noop}
      onEditing={noop}
      onSend={noop}
      onDismiss={noop}
      onReply={noop}
      onResolve={noop}
      onOpenForm={noop}
    />
  );
}

const CARDS: [string, () => ReactNode][] = [
  [
    "approve",
    () => (
      <ChatApprovalCard
        approval={approval}
        busy={false}
        error={false}
        onDecision={noop}
        testId="a"
      />
    ),
  ],
  [
    "approve a connector call",
    () => (
      <ChatApprovalCard
        approval={{
          ...approval,
          connectorCall: { connector: "N-CONN", method: "POST", target: "T-TARGET" },
        }}
        busy={false}
        error={false}
        onDecision={noop}
        testId="a"
      />
    ),
  ],
  [
    "device approval",
    () => (
      <ChatApprovalCard
        approval={{
          ...approval,
          device: {
            device_id: DEVICE,
            capability: "browser",
            target: "T-DEVICE",
            deadline_at: LATER,
          },
        }}
        busy={false}
        error={false}
        onDecision={noop}
        testId="a"
      />
    ),
  ],
  [
    "choice",
    () => <ChatChoiceCard choice={choice} busy={false} error={false} onAnswer={noop} testId="c" />,
  ],
  [
    "form and secret",
    () => <ChatFormCard form={form} busy={false} error={false} onAnswer={noop} testId="f" />,
  ],
  ["preview", () => <ChatSensitivePreviewCard preview={preview} testId="p" />],
  ["test run", () => <ChatTestRunCard run={testRun} saved={null} latest testId="t" />],
  [
    "run result",
    () => <ChatRunResultView executionId="run-7" detail={runDetail} testId="r" timeZone="UTC" />,
  ],
  [
    "run approval",
    () => <RunApprovalCardView name="N-TASK" href="/cockpit/tasks/t1" testId="ra" />,
  ],
  [
    "sign-in renewal",
    () => (
      <ChatReauthCard
        action={{ href: "/x", connectorId: "c", label: "N-CONN", expiresAt: LATER }}
        connectorName="N-CONN"
        busy={false}
        onRenew={noop}
      />
    ),
  ],
  ...SUPPORT_PHASES.map(
    (phase) => [`support ${phase}`, () => support(phase)] as [string, () => ReactNode],
  ),
];

function visible(element: ReactNode, locale: Locale): string {
  const client = new QueryClient();
  client.setQueryData(["devices", "own"], [{ id: DEVICE, device_label: "N-DEVICE" }]);
  const html = render(<QueryClientProvider client={client}>{element}</QueryClientProvider>, locale);
  const attributes = [...html.matchAll(/(?:aria-label|title|placeholder)="([^"]*)"/g)].map(
    (match) => match[1] ?? "",
  );
  return `${html.replace(/<[^>]+>/g, " ")} ${attributes.join(" ")}`
    .replace(/&[a-z#0-9]+;/g, " ")
    .replace(/\b[A-Z]-[A-Z0-9-]+\b/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

for (const locale of ["de", "en"] as const) {
  for (const [name, card] of CARDS) {
    test(`${locale} › the ${name} card shows no raw identifier or outcome word`, () => {
      const text = visible(card(), locale);
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toMatch(IDENTIFIER);
      expect(text).not.toMatch(RAW_WORDS);
      if (locale === "de") expect(text).not.toMatch(ENGLISH_WORDS);
    });
  }
}
