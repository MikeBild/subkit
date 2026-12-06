import type { Meta, StoryObj } from "@storybook/react-vite";
import { LevelMeter } from "./level-meter";

const meta = {
  title: "Atoms/LevelMeter",
  component: LevelMeter,
  tags: ["visual"],
  args: { level: 0.6 },
  argTypes: { level: { control: { type: "range", min: 0, max: 1, step: 0.05 } } },
} satisfies Meta<typeof LevelMeter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Speaking: Story = {};

export const Silent: Story = { args: { level: 0 } };

export const Loud: Story = { args: { level: 1 } };

export const OutOfRangeIsClamped: Story = { args: { level: 3 } };
