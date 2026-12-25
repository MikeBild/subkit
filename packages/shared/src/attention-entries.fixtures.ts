const entry = (id: string, reason: string, over: Record<string, unknown> = {}) => ({
  id,
  class: "failing",
  severity: "urgent",
  kind: "connector",
  subject: { kind: "connector", id, name: id },
  reason,
  trigger: null,
  cause_class: null,
  counts: {},
  since: "2026-12-24T04:00:00.000Z",
  deadline: null,
  detail: null,
  actions: [],
  ...over,
});

export const INBOX_CLIPS = [
  { title: "Heise one", category: "general", source_url: "https://www.heise.de/1" },
  { title: "Heise two", category: "general", source_url: "https://heise.de/2" },
  { title: "Own note", category: "general", source_url: null },
  { title: "Help me", category: "support", source_url: "https://heise.de/3" },
] as const;

export const INBOX_CLIP_ROWS = 3;

export const INBOX_ATTENTION = [
  entry("connector-a", "degraded"),
  entry("connector-a#reauth", "needs_reauth", {
    subject: { kind: "connector", id: "connector-a", name: "connector-a" },
  }),
  entry("connector-b", "degraded"),
  entry("pair:1", "pair_approval_requested", {
    class: "decide",
    kind: "pair_approval_waiting",
    subject: { kind: "workflow", id: "pair-1", name: "Payroll" },
  }),
  entry("intake", "intake_collected", {
    class: "decide",
    kind: "intake_items",
    subject: null,
    counts: { intake: INBOX_CLIPS.length, intake_entries: INBOX_CLIP_ROWS },
  }),
];

export const INBOX_ROWS = 6;
