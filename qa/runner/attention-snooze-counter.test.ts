import { expect, test } from "bun:test";

// Verdict of workspace-admin-snoozes-and-restores-an-entry-in-step on the Inbox surface.
// Since #1703 (5f89c49ac, owner decision of 2026-12-24, supersedes #1353) the Inbox rail
// count nav-intake-count shows every active Inbox row, so it follows the active entries
// that MCP get_attention lists instead of staying at zero.
const { decide } = await import(
  new URL(
    "../exploratory/workspace-admin-snoozes-and-restores-an-entry-in-step/decide.mjs",
    import.meta.url,
  ).href
);

const A = "QA-12 snooze A";
const B = "QA-12 snooze B";
const OTHER = "Add your AI key";

type Snapshot = {
  badge: number;
  list: string[];
  snoozed_section: string[];
  mcp: { items: string[]; snoozed: string[] };
};

function snapshot(hidden: string | null = null): Snapshot {
  const active = [A, B, OTHER].filter((name) => name !== hidden);
  return {
    badge: active.length,
    list: [A, B].filter((name) => name !== hidden),
    snoozed_section: [],
    mcp: { items: active, snoozed: hidden ? [hidden] : [] },
  };
}

function inboxRun() {
  const keys = { a: "connector:a|failing|needs_update", b: "connector:b|failing|needs_update" };
  return {
    surface: "inbox",
    names: { a: A, b: B },
    keys,
    steps: {
      before: snapshot(),
      api_snooze: snapshot(A),
      api_restore_a: snapshot(),
      cockpit_snooze: snapshot(B),
      api_unsnooze: snapshot(),
      too_long: snapshot(),
    } as Record<string, Snapshot>,
    too_long: { status: 422, code: "snooze_too_long", message: "A snooze lasts at most 30 days." },
    actions: [keys.a, keys.a, keys.b, keys.b].map((attention_key, i) => ({
      attention_key,
      trace_id: String(i + 1),
    })),
    audit: ["snoozed", "unsnoozed", "snoozed", "unsnoozed"].map((name, i) => ({
      action: `attention.${name}`,
      trace_id: String(i + 1),
      result: "success",
    })),
  };
}

test("bug #1707: the Inbox rail counts every active row through snooze and restore", () => {
  const verdict = decide(inboxRun());
  expect(verdict.deviation).toBeNull();
  expect(verdict.status).toBe("passed");
});

test("bug #1707: an intake counter that stays at zero while rows are listed is a failure", () => {
  const run = inboxRun();
  for (const step of Object.values(run.steps)) step.badge = 0;
  const verdict = decide(run);
  expect(verdict.status).toBe("failed");
  expect(verdict.deviation.row).toBe("AC-5 before: Inbox and MCP placement");
});

test("bug #1707: a rail count that keeps the snoozed entry is a failure", () => {
  const run = inboxRun();
  run.steps.cockpit_snooze.badge = 3;
  const verdict = decide(run);
  expect(verdict.status).toBe("failed");
  expect(verdict.deviation.row).toBe("AC-5 cockpit_snooze: Inbox and MCP placement");
});

test("bug #1707: a rail count that misses the restored entry is a failure", () => {
  const run = inboxRun();
  run.steps.api_unsnooze.badge = 2;
  const verdict = decide(run);
  expect(verdict.status).toBe("failed");
  expect(verdict.deviation.row).toBe("AC-5 api_unsnooze: Inbox and MCP placement");
});
