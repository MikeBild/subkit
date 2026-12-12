import type { Meta, StoryObj } from "@storybook/react-vite";
import { IconTile } from "@ui/atoms/icon-tile";
import { ArrowRightLeft, FileText, Mail } from "lucide-react";
import { expect, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { ConnectionGraphic } from "./connection-graphic";

const s = moleculesASamples.de.connection;

const meta = {
  title: "Molecules/ConnectionGraphic",
  component: ConnectionGraphic,
  tags: ["visual"],
  args: {
    from: (
      <span className="flex items-center gap-2 text-sm">
        <IconTile icon={Mail} size="sm" />
        {s.from}
      </span>
    ),
    via: ArrowRightLeft,
    to: (
      <span className="flex items-center gap-2 text-sm">
        {s.to}
        <IconTile icon={FileText} size="sm" />
      </span>
    ),
    tone: "success",
    state: s.ok,
  },
  argTypes: {
    tone: { control: "select", options: ["success", "warning", "danger", "info", "neutral"] },
  },
  decorators: [(Story) => <div className="max-w-lg">{Story()}</div>],
} satisfies Meta<typeof ConnectionGraphic>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Connected: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(s.ok)).toBeInTheDocument();
  },
};

export const Expiring: Story = { args: { tone: "warning", state: s.warn } };

export const Broken: Story = { args: { tone: "danger", state: s.fail } };

export const Checking: Story = { args: { tone: "info", state: s.pending } };

export const Unknown: Story = { args: { tone: "neutral", state: s.pending } };
