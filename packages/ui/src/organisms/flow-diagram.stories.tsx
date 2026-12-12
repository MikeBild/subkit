import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { deSamples as S } from "@ui/i18n/samples";
import { expect, waitFor, within } from "storybook/test";
import { FlowDiagram, type FlowDiagramStep } from "./flow-diagram";

const meta = {
  title: "Organisms/FlowDiagram",
  component: FlowDiagram,
  args: {
    steps: [
      { label: S.daily, effect: S.runsAlone, stat: S.avgFast },
      { label: "Mail", detail: "Rechnungen der letzten 24 h", effect: "liest", stat: "Ø 1,2 s" },
      {
        label: "KI",
        detail: S.recognize,
        effect: "verarbeitet",
        stat: "Ø 3,4 s",
      },
      {
        label: "Drive",
        detail: S.fileInto,
        effect: "schreibt",
        stat: "Ø 0,8 s",
      },
    ],
  },
} satisfies Meta<typeof FlowDiagram>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Steps: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByRole("list", { name: "Ablauf" });
    await expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    await expect(within(list).getByText(de.flow.role.trigger)).toBeVisible();
    await expect(within(list).getByText("Ziel")).toBeVisible();
  },
};

export const AgentFlow: Story = {
  tags: ["visual"],
  args: {
    steps: [
      { label: "Montags 07:00" },
      { label: "Agent", detail: S.priceGoal, role: "agent" },
      {
        label: "Nutzt",
        role: "read",
        kind: "plug",
        uses: [{ label: "Websuche" }, { label: "Analytics", kind: "chart" }],
      },
      { label: "Eingang", detail: "Ergebnis", role: "write", kind: "inbox" },
    ],
  },
};

export const Narrow: Story = {
  render: (args) => (
    <div className="w-80">
      <FlowDiagram {...args} />
    </div>
  ),
};

const LONG_FLOW: FlowDiagramStep[] = [
  { label: "Every weekday at 07:00 before the team stand-up", stat: "0.1 s" },
  { label: "GitHub", detail: "Merged pull requests of the last 24 hours across all repositories" },
  { label: "Filter", detail: "Only features and fixes, no dependency bumps" },
  { label: "Jira", detail: "Linked tickets with status and assignee", stat: "1.2 s" },
  { label: "AI summary of every change in plain language for customers", stat: "3.4 s" },
  { label: "Check", detail: "Every entry names a ticket" },
  { label: "Transform", detail: "Markdown for the release notes page" },
  { label: "Notion", detail: "Draft page in the release notes database", effect: "writes" },
  { label: "Slack", detail: "Post a short digest to #releases-and-announcements", effect: "sends" },
  { label: "Mail", detail: "Customer newsletter draft", effect: "writes" },
  { label: "Calendar", detail: "Book the release review meeting" },
  { label: "Inbox", detail: "Result for review", role: "write", kind: "inbox" },
];

const STATUSES: FlowDiagramStep["status"][] = [
  { tone: "success", label: "Done" },
  { tone: "success", label: "Done" },
  { tone: "info", label: "Running", pulse: true },
];

const noNodeOverflows: Story["play"] = async ({ canvasElement }) => {
  const diagram = canvasElement.querySelector<HTMLElement>("[data-slot=flow-diagram]");
  if (!diagram) throw new Error("flow diagram missing");
  await waitFor(() => expect(diagram.dataset.columns).toBeDefined());
  await expect(diagram.scrollWidth).toBeLessThanOrEqual(diagram.clientWidth);
  const box = diagram.getBoundingClientRect();
  const nodes = [...diagram.querySelectorAll<HTMLElement>("[data-slot=flow-node]")];
  await expect(nodes.length).toBeGreaterThanOrEqual(8);
  for (const node of nodes) {
    await expect(node.scrollWidth).toBeLessThanOrEqual(node.clientWidth);
    await expect(node.getBoundingClientRect().right).toBeLessThanOrEqual(box.right + 0.5);
  }
};

const at = (width: number, density: "compact" | "large" = "large"): Story => ({
  tags: ["visual"],
  args: { steps: LONG_FLOW, density },
  render: (args) => (
    <div style={{ width }}>
      <FlowDiagram {...args} />
    </div>
  ),
  play: noNodeOverflows,
});

export const LongFlowPhone = at(390);
export const LongFlowTablet: Story = {
  ...at(768),
  play: async (context) => {
    await noNodeOverflows(context);
    const diagram = context.canvasElement.querySelector<HTMLElement>("[data-slot=flow-diagram]");
    await expect(Number(diagram?.dataset.columns)).toBeGreaterThan(1);
    await expect(context.canvasElement.querySelector("[data-arrow=turn]")).not.toBeNull();
  },
};
export const LongFlowDesktop = at(1440);
export const LongFlowNarrowCard = at(320, "compact");
export const CompactInCard: Story = {
  ...at(560, "compact"),
  args: {
    density: "compact",
    steps: LONG_FLOW.slice(0, 8).map((step, index) => ({
      ...step,
      status: STATUSES[index] ?? { tone: "neutral", label: "Waiting" },
    })),
  },
};
export const PhoneIsVertical: Story = {
  ...at(390),
  play: async (context) => {
    await noNodeOverflows(context);
    const diagram = context.canvasElement.querySelector<HTMLElement>("[data-slot=flow-diagram]");
    await expect(diagram?.dataset.columns).toBe("1");
    await expect(context.canvasElement.querySelector("[data-arrow=down]")).not.toBeNull();
  },
};
