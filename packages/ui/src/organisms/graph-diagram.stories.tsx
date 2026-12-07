import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { GRAPH_SAMPLE, STATE_MACHINE } from "@ui/test/viz-samples";
import { expect, waitFor, within } from "storybook/test";
import { GraphDiagram } from "./graph-diagram";

const meta = {
  title: "Organisms/GraphDiagram",
  component: GraphDiagram,
  args: { nodes: GRAPH_SAMPLE.nodes, edges: GRAPH_SAMPLE.edges, label: "Request routing" },
  tags: ["visual"],
} satisfies Meta<typeof GraphDiagram>;

export default meta;
type Story = StoryObj<typeof meta>;

const MANY = {
  nodes: Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, label: `Service ${i + 1}` })),
  edges: Array.from({ length: 29 }, (_, i) => ({ from: `n${Math.floor(i / 3)}`, to: `n${i + 1}` })),
};

const fits: Story["play"] = async ({ canvasElement }) => {
  const graph = canvasElement.querySelector<HTMLElement>("[data-slot=graph-diagram]");
  if (!graph) throw new Error("graph missing");
  await waitFor(() => expect(graph.querySelectorAll("path").length).toBeGreaterThan(1));
  await expect(graph.scrollWidth).toBeLessThanOrEqual(graph.clientWidth + 1);
  const box = graph.getBoundingClientRect();
  for (const node of graph.querySelectorAll<HTMLElement>("[data-slot=graph-node]")) {
    await expect(node.getBoundingClientRect().right).toBeLessThanOrEqual(box.right + 1);
    await expect(node.scrollWidth).toBeLessThanOrEqual(node.clientWidth + 1);
  }
};

const at = (width: number, data: Partial<Story["args"]> = {}): Story => ({
  args: data,
  render: (args) => (
    <div style={{ width }}>
      <GraphDiagram {...args} />
    </div>
  ),
  play: fits,
});

export const Dependencies = at(768);
export const Phone: Story = {
  ...at(358),
  play: async (context) => {
    await fits(context);
    const graph = context.canvasElement.querySelector<HTMLElement>("[data-slot=graph-diagram]");
    await expect(graph?.dataset.direction).toBe("down");
  },
};
export const Desktop: Story = {
  ...at(1440),
  play: async (context) => {
    await fits(context);
    const graph = context.canvasElement.querySelector<HTMLElement>("[data-slot=graph-diagram]");
    await expect(graph?.dataset.direction).toBe("right");
  },
};
export const StateMachineWithCycles: Story = {
  ...at(768, { ...STATE_MACHINE, label: "Workflow states" }),
  play: async (context) => {
    await fits(context);
    await expect(
      within(context.canvasElement).getByText(new RegExp(`In review.*${de.viz.backTo} Draft`)),
    ).toBeInTheDocument();
  },
};
export const ManyNodesPhone = at(358, { ...MANY, label: "Services" });
export const ManyNodesDesktop = at(1440, { ...MANY, label: "Services" });
export const EnglishDark: Story = { ...at(768), globals: { locale: "en", theme: "dark" } };
