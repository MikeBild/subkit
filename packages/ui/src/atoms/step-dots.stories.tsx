import type { Meta, StoryObj } from "@storybook/react-vite";
import { atomsSamples } from "../i18n/samples/atoms";
import { StepDots } from "./step-dots";

const s = atomsSamples.de;

const meta = {
  title: "Atoms/StepDots",
  component: StepDots,
  tags: ["visual"],
  args: { current: 1, total: 4, label: s.stepDots(2, 4) },
} satisfies Meta<typeof StepDots>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Middle: Story = {};

export const First: Story = { args: { current: 0, label: s.stepDots(1, 4) } };

export const Last: Story = { args: { current: 3, label: s.stepDots(4, 4) } };

export const ManySteps: Story = { args: { current: 5, total: 10, label: s.stepDots(6, 10) } };

export const Hidden: Story = { args: { visible: false } };
