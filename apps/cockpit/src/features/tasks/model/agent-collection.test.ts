import { describe, expect, test } from "bun:test";
import { deriveCollection, initialCollectionState } from "@ui/lib/collection";
import { type Locale, type TranslationKey, translate } from "@/lib/i18n";
import {
  AGENT_STATE_KEYS,
  AGENT_STATES,
  type AgentRow,
  agentBadge,
  agentCollectionConfig,
  agentState,
  agentTrigger,
} from "./agent-collection";
import { latestRun, run, task } from "./tasks-fixtures";
import type { TaskRun, TaskView } from "./tasks-model";

const tr = (locale: Locale) => (key: TranslationKey, values?: Record<string, string | number>) =>
  translate(locale, key, values);

function agent(change: Partial<TaskView>, state: TaskRun["state"] | null): TaskView {
  return task({
    grant_live: true,
    ...change,
    latest_run: latestRun(state ? run({ state }) : null),
  });
}

const CASES: { name: string; task: TaskView; state: (typeof AGENT_STATES)[number] }[] = [
  { name: "ready", task: agent({ id: "t-ready" }, null), state: "planned" },
  {
    name: "scheduled",
    task: agent({ id: "t-scheduled", schedule_cron: "0 8 * * 1" }, null),
    state: "planned",
  },
  { name: "sleeping", task: agent({ id: "t-sleeping" }, "sleeping"), state: "planned" },
  {
    name: "completed",
    task: agent({ id: "t-completed", schedule_cron: "0 8 * * 1" }, "completed"),
    state: "planned",
  },
  { name: "aborted", task: agent({ id: "t-aborted" }, "aborted"), state: "planned" },
  { name: "running", task: agent({ id: "t-running" }, "running"), state: "running" },
  { name: "failed", task: agent({ id: "t-failed" }, "failed"), state: "needs" },
  { name: "waiting", task: agent({ id: "t-waiting" }, "waiting"), state: "needs" },
  {
    name: "grant required",
    task: agent({ id: "t-grant", schedule_cron: "0 8 * * 1", grant_live: false }, null),
    state: "needs",
  },
  {
    name: "paused",
    task: agent({ id: "t-paused", paused_at: "2026-11-18T08:00:00Z" }, "sleeping"),
    state: "paused",
  },
];

const row = (item: TaskView): AgentRow => ({
  id: item.id,
  task: item,
  title: item.name,
  category: "Sonstiges",
  state: agentState(item),
  chain: [],
  bars: [],
});

describe("agent state", () => {
  for (const entry of CASES)
    test(`a ${entry.name} task belongs to ${entry.state}`, () => {
      expect(agentState(entry.task)).toBe(entry.state);
    });

  test("only a task whose run is actually running counts as running", () => {
    const running = CASES.filter((entry) => agentState(entry.task) === "running");
    expect(running.map((entry) => entry.name)).toEqual(["running"]);
  });

  test("a planned task carries its own badge with the reason from the shared status", () => {
    const scheduled = agent({ schedule_cron: "0 8 * * 1" }, null);
    expect(agentBadge(scheduled)).toEqual({
      label: "agc.state.planned",
      tone: "info",
      hint: "tasks.strip.scheduled",
    });
    expect(agentBadge(agent({}, "sleeping"))?.hint).toBe("tasks.strip.sleeping");
    expect(agentBadge(agent({}, "running"))).toBeUndefined();
    expect(agentBadge(agent({}, "failed"))).toEqual({
      label: "agc.state.failed",
      tone: "danger",
      hint: "agc.reason.failed",
    });
    expect(agentBadge(agent({ paused_at: "2026-11-18T08:00:00Z" }, null))).toEqual({
      label: "agc.state.paused",
      tone: "neutral",
    });
  });
});

const DE = {
  needs: translate("de", AGENT_STATE_KEYS.needs),
  running: translate("de", AGENT_STATE_KEYS.running),
};

describe("agent collection", () => {
  const config = agentCollectionConfig(tr("de"));
  const byState = initialCollectionState(config, { group: "state" });

  test("groups needs, running, planned and paused in that order", () => {
    const result = deriveCollection(
      CASES.map((entry) => row(entry.task)),
      config,
      byState,
    );
    expect(result.groups.map((group) => group.label)).toEqual([
      DE.needs,
      DE.running,
      "Geplant",
      "Pausiert",
    ]);
    expect(result.groups.find((group) => group.label === DE.running)?.total).toBe(1);
    expect(result.groups.find((group) => group.label === "Geplant")?.total).toBe(5);
  });

  test("each chip counts exactly its group and the chips add up to all", () => {
    const rows = CASES.map((entry) => row(entry.task));
    const result = deriveCollection(rows, config, byState);
    const chips = new Map(result.chips.map((chip) => [chip.id, chip.count]));
    expect([...chips.keys()]).toEqual(["all", "needs", "running", "planned", "paused"]);
    const dots = new Map(result.chips.map((chip) => [chip.id, chip.dot]));
    expect(dots.get("planned")).toBe("bg-info-ink");
    expect(dots.get("planned")).not.toBe(dots.get("running"));
    for (const group of result.groups) {
      const state = AGENT_STATES.find(
        (entry) => translate("de", AGENT_STATE_KEYS[entry]) === group.label,
      );
      expect(state).toBeDefined();
      expect(chips.get(state ?? "")).toBe(group.total);
    }
    const parts = AGENT_STATES.reduce((sum, state) => sum + (chips.get(state) ?? 0), 0);
    expect(parts).toBe(chips.get("all") ?? -1);
    const needs = deriveCollection(rows, config, { ...byState, filter: "needs" });
    expect(needs.shown.every((entry) => entry.state === "needs")).toBe(true);
    expect(needs.shown).toHaveLength(chips.get("needs") ?? -1);
  });

  test("without planned tasks there is no planned group and its chip counts zero", () => {
    const rows = CASES.filter((entry) => entry.state !== "planned").map((entry) => row(entry.task));
    const result = deriveCollection(rows, config, byState);
    expect(result.groups.map((group) => group.label)).not.toContain("Geplant");
    expect(result.chips.find((chip) => chip.id === "planned")?.count).toBe(0);
  });

  test("speaks English when the language switches", () => {
    const en = agentCollectionConfig(tr("en"));
    const result = deriveCollection(
      CASES.map((entry) => row(entry.task)),
      en,
      initialCollectionState(en, { group: "state" }),
    );
    expect(result.groups.map((group) => group.label)).toContain("Planned");
    expect(result.chips.find((chip) => chip.id === "planned")?.label).toBe("Planned");
    expect(translate("de", "agc.state.planned")).toBe("Geplant");
    expect(translate("en", "agc.state.planned")).toBe("Planned");
  });
});

describe("agent trigger", () => {
  const once = { schedule_cron: null, schedule_run_at: "2026-12-12T08:00:00.000Z" };

  test("a one-time start shows its date and time in the person's time zone", () => {
    const de = agentTrigger(once, tr("de"), "de-DE", "Europe/Berlin");
    expect(de).toBe("einmalig am 12.12.2026, 09:00");
    const en = agentTrigger(once, tr("en"), "en-US", "America/New_York");
    expect(en).toStartWith("once on Dec 12, 2026");
    expect(en).toContain("3:00");
    expect(de).not.toContain(translate("de", "agc.manual"));
  });

  test("a cron and a manual task keep their words", () => {
    expect(
      agentTrigger({ schedule_cron: null, schedule_run_at: null }, tr("de"), "de-DE", "UTC"),
    ).toBe("von Hand");
  });
});
