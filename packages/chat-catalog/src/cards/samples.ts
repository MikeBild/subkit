import type { FlowStep } from "../catalog/values.ts";
import type { Card, CardKind, CardOf } from "./kinds.ts";

const link = "https://app.subkit.dev/cockpit/chat/c-1";

export const SAMPLE_STEPS: FlowStep[] = [
  {
    id: "s1",
    label: "New invoice in Gmail",
    role: "trigger",
    effect: "none",
    status: "ok",
    ms: 120,
  },
  { id: "s2", label: "Read the PDF", role: "read", effect: "reads", status: "ok", ms: 840 },
  { id: "s3", label: "Extract amount and due date", role: "ai", effect: "none", status: "running" },
  {
    id: "s4",
    label: "Add a row in the sheet",
    role: "target",
    effect: "writes",
    status: "pending",
  },
];

export const SAMPLE_CARDS = {
  choice: {
    id: "card-choice-0001",
    ref: "c1",
    kind: "choice",
    state: "open",
    title: "Which sheet should receive invoices?",
    body: "I found two sheets with a matching header.",
    options: [
      { value: "finance", label: "Finance 2026" },
      { value: "inbox", label: "Invoices inbox" },
      { value: "new", label: "Create a new sheet" },
    ],
    escape: "rephrase",
    link,
  },
  multi: {
    id: "card-multi-0001",
    ref: "m1",
    kind: "multi",
    state: "open",
    title: "Which labels should the workflow watch?",
    options: [
      { value: "invoices", label: "Invoices" },
      { value: "receipts", label: "Receipts" },
      { value: "contracts", label: "Contracts" },
    ],
    selected: ["invoices"],
    link,
  },
  form: {
    id: "card-form-0001",
    ref: "f1",
    kind: "form",
    state: "open",
    title: "Connection details",
    fields: [
      { id: "email", label: "Notification email", kind: "email", required: true },
      {
        id: "repo",
        label: "Repository",
        kind: "text",
        required: true,
        pattern: "^[\\w.-]+/[\\w.-]+$",
        patternMessage: "Use owner/name",
      },
      { id: "budget", label: "Monthly budget", kind: "number", min: 0, max: 500 },
      { id: "start", label: "Start date", kind: "date" },
    ],
    values: { repo: "subkit/demo" },
    link,
  },
  "final-run": {
    id: "card-final-run-0001",
    ref: "f1",
    kind: "final-run",
    state: "open",
    title: "Run the invoice workflow?",
    summary: "Runs on every new invoice email and adds a row to Finance 2026.",
    effects: [
      { kind: "read", label: "Gmail", target: "Invoices label" },
      { kind: "write", label: "Google Sheets", target: "Finance 2026" },
    ],
    steps: SAMPLE_STEPS,
    phase: "ready",
    canRun: true,
    canTurnOn: true,
    link,
  },
  preview: {
    id: "card-preview-0001",
    ref: "p1",
    kind: "preview",
    state: "open",
    title: "Dry run with the last 3 invoices",
    steps: SAMPLE_STEPS,
    sample: {
      caption: "Rows the workflow would add",
      columns: [
        { key: "vendor", label: "Vendor" },
        { key: "amount", label: "Amount", align: "right" },
        { key: "due", label: "Due" },
      ],
      rows: [
        { vendor: "Acme Hosting", amount: "49.00 EUR", due: "2026-12-15" },
        { vendor: "Paper Co", amount: "12.80 EUR", due: "2026-12-20" },
      ],
    },
    verdict: { ok: true, text: "Matches the goal: every invoice becomes one row." },
    link,
  },
  result: {
    id: "card-result-0001",
    ref: "r1",
    kind: "result",
    state: "fulfilled",
    title: "Weekly report sent",
    outcome: "partial",
    summary: "Sent to 4 of 5 recipients. One address bounced.",
    facts: [
      { label: "Recipients", value: "5" },
      { label: "Bounced", value: "1" },
    ],
    chart: {
      type: "bar",
      title: "Mails per day",
      categories: ["Mon", "Tue", "Wed"],
      series: [
        {
          name: "Sent",
          data: [
            { label: "Mon", value: 4 },
            { label: "Tue", value: 6 },
            { label: "Wed", value: 3 },
          ],
        },
      ],
    },
    link,
  },
  status: {
    id: "card-status-0001",
    ref: "s1",
    kind: "status",
    state: "open",
    title: "Running the invoice workflow",
    phase: "running",
    steps: SAMPLE_STEPS,
    link,
  },
  explain: {
    id: "card-explain-0001",
    ref: "e1",
    kind: "explain",
    state: "open",
    title: "Workflow or task?",
    markdown:
      "A **workflow** is a fixed flow with the same steps every time. A **task** is a goal with a schedule that uses workflows.",
    facts: [
      { label: "Workflow", value: "Fixed steps" },
      { label: "Task", value: "Goal with schedule" },
    ],
    link,
  },
  "secret-once": {
    id: "card-secret-0001",
    ref: "k1",
    kind: "secret-once",
    state: "open",
    title: "Your new API key",
    label: "API key",
    secret: "sk_example_0000000000000000",
    link,
  },
  support: {
    id: "card-support-0001",
    ref: "h1",
    kind: "support",
    state: "open",
    title: "Report a problem",
    problem: "Saving the invoice workflow hangs after the dry run.",
    context: [
      { label: "Conversation", value: "c-1" },
      { label: "Run", value: "run-42" },
      { label: "Error code", value: "SAVE_TIMEOUT" },
    ],
    diagnostics: "app 14.9.1 · engine reachable · 2 pending requests",
    attachments: 1,
    screenshot: true,
    delivery: "draft",
    link,
  },
} satisfies { [K in CardKind]: CardOf<K> };

export const ALL_SAMPLE_CARDS: readonly Card[] = Object.values(SAMPLE_CARDS);
