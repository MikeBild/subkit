import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { RecordingIndicator } from "./recording-indicator";

const s = moleculesBSamples.de.recording;

const meta = {
  title: "Molecules/RecordingIndicator",
  component: RecordingIndicator,
  tags: ["visual"],
  args: { phase: "recording", label: s.recording, elapsed: s.elapsed, level: 0.6 },
  argTypes: {
    phase: { control: "inline-radio", options: ["recording", "working"] },
    level: { control: { type: "range", min: 0, max: 1, step: 0.05 } },
  },
} satisfies Meta<typeof RecordingIndicator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Recording: Story = {
  play: async ({ canvasElement }) => {
    const status = within(canvasElement).getByRole("status");
    await expect(status).toHaveTextContent(s.recording);
    await expect(status).toHaveTextContent(s.elapsed);
  },
};

export const Silent: Story = { args: { level: 0 } };

export const Loud: Story = { args: { level: 1 } };

export const Working: Story = {
  args: { phase: "working", label: s.working },
  play: async ({ canvasElement }) => {
    const status = within(canvasElement).getByRole("status");
    await expect(status).toHaveTextContent(s.working);
    await expect(status).not.toHaveTextContent(s.elapsed);
  },
};
