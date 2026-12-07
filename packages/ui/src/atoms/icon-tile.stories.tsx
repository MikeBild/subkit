import type { Meta, StoryObj } from "@storybook/react-vite";
import { FLOW_TOKENS } from "@ui/lib/flow-vocabulary";
import { Bell } from "lucide-react";
import { IconTile } from "./icon-tile";

const meta = {
  title: "Atoms/IconTile",
  component: IconTile,
  args: { icon: Bell, size: "md" },
  argTypes: { token: { control: "select", options: [undefined, ...FLOW_TOKENS] } },
} satisfies Meta<typeof IconTile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Muted: Story = {};
export const Outline: Story = { args: { variant: "outline" } };
export const Tone: Story = { args: { tone: "warning" } };

export const RoleTokens: Story = {
  tags: ["visual"],
  render: (args) => (
    <div className="flex gap-2">
      {FLOW_TOKENS.map((token) => (
        <IconTile key={token} {...args} token={token} />
      ))}
    </div>
  ),
};
