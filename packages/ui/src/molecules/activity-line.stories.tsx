import type { Meta, StoryObj } from "@storybook/react-vite";
import { Loader2, Mail, PlugZap } from "lucide-react";
import { expect, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { ActivityLine } from "./activity-line";

const s = moleculesASamples.de.activity;

const meta = {
  title: "Molecules/ActivityLine",
  component: ActivityLine,
  args: { icon: Mail, children: s.reading },
  tags: ["visual"],
} satisfies Meta<typeof ActivityLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("status")).toHaveTextContent(s.reading);
  },
};

export const Probing: Story = { args: { icon: PlugZap, children: s.probing } };

export const Spinning: Story = {
  args: { icon: Loader2, children: s.reading, className: "[&>svg]:animate-spin" },
};

export const LongText: Story = {
  args: { icon: Loader2, children: s.long },
  decorators: [(Story) => <div className="max-w-sm">{Story()}</div>],
};
