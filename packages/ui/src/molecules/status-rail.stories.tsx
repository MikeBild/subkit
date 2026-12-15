import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import type { StepState } from "../lib/status-vocabulary";
import { type RailStep, StatusRail } from "./status-rail";

const s = moleculesBSamples.de.rail;

const steps = (states: readonly StepState[]): RailStep[] =>
  states.map((state, index) => ({ label: s.steps[index] ?? `${index + 1}`, state }));

const meta = {
  title: "Molecules/StatusRail",
  component: StatusRail,
  args: {
    steps: steps(["done", "done", "active", "pending", "pending"]),
    state: "running",
    label: s.running,
    stepWords: s.stepWords,
    railLabel: s.railLabel,
  },
  argTypes: { size: { control: "inline-radio", options: ["xs", "sm"] } },
} satisfies Meta<typeof StatusRail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Running: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const items = within(canvas.getByRole("list", { name: s.railLabel })).getAllByRole("listitem");
    await expect(items).toHaveLength(5);
    await expect(items[2]).toHaveAttribute("aria-current", "step");
    await expect(items[2]).toHaveTextContent(`${s.steps[2]}: ${s.stepWords.active}`);
  },
};

export const WorkingInBackground: Story = {
  args: { working: true, size: "xs" },
  play: async ({ canvasElement }) => {
    const marker = canvasElement.querySelector('[data-slot="status-rail-working-marker"]');
    await expect(marker).not.toBeNull();
    await expect(marker?.closest("li")).toHaveAttribute("aria-current", "step");
    await expect(
      canvasElement.querySelectorAll('[data-slot="status-rail-working-marker"]'),
    ).toHaveLength(1);
  },
};

export const WaitingForYou: Story = {
  tags: ["visual"],
  args: {
    steps: steps(["done", "done", "done", "waiting", "pending"]),
    state: "you",
    label: s.waiting,
  },
};

export const Failed: Story = {
  tags: ["visual"],
  args: {
    steps: steps(["done", "failed", "pending", "pending"]),
    state: "failed",
    label: s.failed,
  },
};

export const Done: Story = {
  tags: ["visual"],
  args: { steps: steps(["done", "done", "done", "done", "done"]), state: "done", label: s.done },
};

export const NoSteps: Story = {
  tags: ["visual"],
  args: { steps: [], state: "preparing", label: s.preparing },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("list")).toBeNull();
    await expect(canvas.getByRole("status")).toHaveTextContent(s.preparing);
  },
};

export const ManySteps: Story = {
  args: {
    steps: steps([
      "done",
      "done",
      "done",
      "done",
      "done",
      "active",
      "pending",
      "pending",
      "pending",
    ]),
  },
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByRole("list", { name: s.railLabel });
    await expect(within(list).getAllByRole("listitem")).toHaveLength(7);
  },
};

export const ExtraSmall: Story = { tags: ["visual"], args: { size: "xs" } };
