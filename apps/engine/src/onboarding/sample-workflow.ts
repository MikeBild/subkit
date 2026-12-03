import { SETUP_JOB_TITLES, SETUP_SAMPLE_COPY } from "@shared/i18n/setup-jobs.ts";
import type { SetupJob } from "@shared/setup-jobs.ts";
import type { WorkspaceLanguage } from "@shared/workspace-language.ts";

interface Sample {
  rows: Record<string, string | number | boolean>[];
  expression: string;
}

const samples: Record<SetupJob, Sample> = {
  invoices: {
    rows: [{ date: "2026-01-12", sender: "example.org", file: "invoice-1042.pdf" }],
    expression:
      "return input.scope.sample.data.map(row => [row.date, row.sender, row.file].join('_'));",
  },
  dailyNumbers: {
    rows: [
      { orders: 4, revenue_eur: 80 },
      { orders: 2, revenue_eur: 70 },
    ],
    expression:
      "const rows = input.scope.sample.data; return { orders: rows.reduce((n, row) => n + row.orders, 0), revenue_eur: rows.reduce((n, row) => n + row.revenue_eur, 0) };",
  },
  weekSummary: {
    rows: [
      { ticket: "DEMO-1", completed: true },
      { ticket: "DEMO-2", completed: false },
    ],
    expression:
      "const rows = input.scope.sample.data; return { completed: rows.filter(row => row.completed).map(row => row.ticket), open: rows.filter(row => !row.completed).map(row => row.ticket) };",
  },
  tickets: {
    rows: [
      { ticket: "DEMO-12", closed: false },
      { ticket: "DEMO-13", closed: true },
    ],
    expression: "return input.scope.sample.data.filter(row => !row.closed).map(row => row.ticket);",
  },
  prices: {
    rows: [{ previous_eur: 25, current_eur: 30 }],
    expression:
      "return input.scope.sample.data.map(row => ({ ...row, change_eur: row.current_eur - row.previous_eur }));",
  },
  payment: {
    rows: [
      { order: "DEMO-42", paid: true },
      { order: "DEMO-43", paid: false },
    ],
    expression: "return input.scope.sample.data.filter(row => row.paid).map(row => row.order);",
  },
  morningBrief: {
    rows: [
      { kind: "meeting", time: "09:30", title: "DEMO Weekly" },
      { kind: "meeting", time: "14:00", title: "DEMO Review" },
      { kind: "mail", from: "example.org", subject: "DEMO Offer", unread: true },
      { kind: "mail", from: "example.com", subject: "DEMO Invoice", unread: false },
    ],
    expression:
      "const rows = input.scope.sample.data; const meetings = rows.filter(row => row.kind === 'meeting').sort((a, b) => a.time.localeCompare(b.time)); return { meetings: meetings.map(row => row.time + ' ' + row.title), unread: rows.filter(row => row.kind === 'mail' && row.unread).length, first_meeting: meetings.length > 0 ? meetings[0].time : null };",
  },
};

export function sampleWorkflow(job: SetupJob, language: WorkspaceLanguage) {
  const sample = samples[job];
  return {
    slug: `sample-${job.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`,
    name: `${SETUP_SAMPLE_COPY[language].prefix} · ${SETUP_JOB_TITLES[job][language]}`,
    description: SETUP_SAMPLE_COPY[language].description,
    steps: [
      {
        id: "sample",
        kind: "transform",
        language: "javascript",
        expression: `return ${JSON.stringify(sample.rows)};`,
      },
      { id: "result", kind: "transform", language: "javascript", expression: sample.expression },
    ],
  };
}
