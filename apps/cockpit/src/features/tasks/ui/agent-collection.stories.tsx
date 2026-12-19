import type { Meta, StoryObj } from "@storybook/react-vite";
import { useCollection } from "@ui/hooks/use-collection";
import { useMemo } from "react";
import { expect, fn, within } from "storybook/test";
import { LOCALE_TAGS } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { storyText, withI18n } from "@/lib/story-i18n";
import {
  AGENT_STATE_KEYS,
  type AgentState,
  agentCollectionConfig,
  agentRow,
} from "../model/agent-collection";
import { formPlan, type TaskRun, type TaskView } from "../model/tasks-model";
import { AgentCollection } from "./agent-collection";

const NOW = new Date("2026-12-08T10:00:00.000Z");

function agent(
  id: string,
  name: string,
  change: Partial<TaskView>,
  state: TaskRun["state"] | null,
): TaskView {
  const goal = `${name}: checks the status and reports the result.`;
  return {
    id: `018f4b4a-6d33-7b3a-9c2d-0000000001${id}`,
    name,
    description: null,
    category: "other",
    owner_id: "018f4b4a-6d33-7b3a-9c2d-000000000009",
    goal,
    done_when: "The result is in the inbox.",
    plan: formPlan(name, goal, "The result is in the inbox."),
    bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
    environment: "prod",
    schedule_cron: null,
    schedule_timezone: null,
    schedule_run_at: null,
    last_claimed_at: null,
    paused_at: null,
    paused_by: null,
    paused_reason: null,
    max_turns: 20,
    run_deadline_minutes: 240,
    fingerprint: "a".repeat(64),
    revision: 1,
    lifecycle: "active",
    source_conversation_id: null,
    source_message_id: null,
    created_at: "2026-11-01T08:00:00.000Z",
    updated_at: "2026-11-18T08:00:00.000Z",
    latest_run: state
      ? {
          id: `018f4b4a-6d33-7b3a-9c2d-0000000002${id}`,
          state,
          waiting_reason: null,
          next_check_at: null,
          deadline_at: null,
          started_at: "2026-12-08T09:00:00.000Z",
          ended_at: null,
          conversation_id: null,
        }
      : null,
    grant_live: true,
    next_start_at: null,
    ...change,
  };
}

const TASKS: TaskView[] = [
  agent("01", "Rechnungen nachfassen", {}, "failed"),
  agent("02", "Freigaben einsammeln", { schedule_cron: "0 8 * * 1", grant_live: false }, null),
  agent("03", "Belege abgleichen", {}, "running"),
  agent("04", "Wochenzahlen", { schedule_cron: "0 8 * * 1" }, null),
  agent("05", "Quartalsbericht", { schedule_run_at: "2026-12-12T08:00:00.000Z" }, null),
  agent("06", "Lieferstatus", {}, "sleeping"),
  agent("07", "Preise beobachten", { paused_at: "2026-11-18T08:00:00.000Z" }, null),
];

function AgentCollectionStory({
  tasks,
  filter,
}: {
  tasks: readonly TaskView[];
  filter: "all" | AgentState;
}) {
  const { t, locale } = useI18n();
  const config = useMemo(() => agentCollectionConfig(t), [t]);
  const rows = useMemo(
    () =>
      tasks.map((item) =>
        agentRow(item, {
          t,
          localeTag: LOCALE_TAGS[locale],
          timeZone: "Europe/Berlin",
          category: t("catalog.categoryOther"),
          workflows: new Map(),
          runs: [],
          now: NOW,
        }),
      ),
    [tasks, t, locale],
  );
  const model = useCollection(rows, config, { defaultState: { group: "state", filter } });
  return <AgentCollection model={model} onOpen={fn()} />;
}

const meta = {
  title: "Features/Tasks/AgentCollection",
  component: AgentCollectionStory,
  tags: ["visual"],
  decorators: [withI18n],
  args: { tasks: TASKS, filter: "all" },
} satisfies Meta<typeof AgentCollectionStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllGroups: Story = {
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    for (const state of ["needs", "running", "planned", "paused"] as const)
      await expect(
        canvas.getByRole("region", { name: storyText(globals, AGENT_STATE_KEYS[state]) }),
      ).toBeVisible();
  },
};

export const Needs: Story = {
  args: { filter: "needs" },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Rechnungen nachfassen")).toBeVisible();
    await expect(canvas.getByText("Freigaben einsammeln")).toBeVisible();
    await expect(canvas.queryByText("Wochenzahlen")).toBeNull();
    await expect(
      canvas.getAllByText(storyText(globals, "agc.state.failed")).length,
    ).toBeGreaterThan(0);
  },
};

export const Running: Story = {
  args: { filter: "running" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Belege abgleichen")).toBeVisible();
    await expect(canvas.queryByText("Wochenzahlen")).toBeNull();
    await expect(canvas.queryByText("Lieferstatus")).toBeNull();
  },
};

export const Planned: Story = {
  args: { filter: "planned" },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    for (const name of ["Wochenzahlen", "Quartalsbericht", "Lieferstatus"])
      await expect(canvas.getByText(name)).toBeVisible();
    await expect(canvas.queryByText("Belege abgleichen")).toBeNull();
    const once = storyText(globals, "agc.once", { at: "" }).trim();
    const chains = [...canvasElement.querySelectorAll('[data-slot="flow-chain"]')];
    await expect(chains.some((chain) => chain.getAttribute("aria-label")?.includes(once))).toBe(
      true,
    );
    await expect(
      canvas.getAllByText(storyText(globals, "agc.state.planned")).length,
    ).toBeGreaterThanOrEqual(3);
  },
};

export const Paused: Story = {
  args: { filter: "paused" },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Preise beobachten")).toBeVisible();
    await expect(
      canvas.getAllByText(storyText(globals, "agc.state.paused")).length,
    ).toBeGreaterThan(0);
  },
};

export const NoPlanned: Story = {
  args: {
    tasks: TASKS.filter(
      (item) => !["Wochenzahlen", "Quartalsbericht", "Lieferstatus"].includes(item.name),
    ),
  },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole("region", { name: storyText(globals, "agc.state.planned") }),
    ).toBeNull();
    await expect(canvas.queryAllByText(storyText(globals, "agc.state.planned"))).toHaveLength(0);
  },
};
