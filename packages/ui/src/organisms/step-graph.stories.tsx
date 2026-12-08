import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "@ui/atoms/badge";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { Calculator, Hand, Mail, Play, ScrollText, Zap } from "lucide-react";
import { expect, within } from "storybook/test";
import { StepGraph, type StepState } from "./step-graph";

const s = organismsSamples.de.stepGraph;
const icons = [Zap, Play, Calculator, Hand, Mail, ScrollText] as const;

const steps = (states: readonly StepState[]) =>
  states.map((state, index) => ({
    label: s.steps[index] ?? "",
    state,
    icon: icons[index % icons.length] ?? Zap,
  }));

const meta = {
  title: "Organisms/StepGraph",
  component: StepGraph,
  args: { label: s.label, steps: steps(["done", "done", "active", "pending", "pending"]) },
  tags: ["visual"],
} satisfies Meta<typeof StepGraph>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Running: Story = {
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByRole("list", { name: s.label });
    await expect(within(list).getAllByRole("listitem")).toHaveLength(5);
    await expect(list.querySelector('[aria-current="step"]')).toHaveAttribute(
      "data-state",
      "active",
    );
  },
};

export const Few: Story = { args: { steps: steps(["done", "active", "pending"]) } };

export const WaitingForApproval: Story = {
  args: { steps: steps(["done", "done", "done", "waiting", "pending"]) },
};

export const Failed: Story = { args: { steps: steps(["done", "failed", "pending", "pending"]) } };

export const AllDone: Story = {
  args: { steps: steps(["done", "done", "done", "done", "done", "done"]) },
};

export const ManySteps: Story = {
  args: {
    steps: steps(["done", "done", "done", "done", "active", "pending", "pending", "pending"]),
  },
};

export const WithSub: Story = {
  args: {
    steps: steps(["done", "active", "pending"]).map((step, index) =>
      index === 0 ? { ...step, sub: <Badge variant="secondary">{s.sub}</Badge> } : step,
    ),
  },
};
