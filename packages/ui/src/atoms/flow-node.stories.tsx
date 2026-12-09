import type { Meta, StoryObj } from "@storybook/react-vite";
import { STEP_ROLES } from "@ui/lib/flow-vocabulary";
import { expect, within } from "storybook/test";
import { FlowNode } from "./flow-node";

const meta = {
  title: "Atoms/FlowNode",
  component: FlowNode,
  args: { role: "trigger", kind: "schedule", size: "large" },
  argTypes: {
    role: { control: "inline-radio", options: STEP_ROLES },
    size: { control: "inline-radio", options: ["mini", "large"] },
  },
} satisfies Meta<typeof FlowNode>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Trigger: Story = { tags: ["visual"] };
export const Read: Story = { args: { role: "read", kind: "github" } };
export const Compute: Story = { args: { role: "compute", kind: "ai" } };
export const Write: Story = { args: { role: "write", kind: "drive" } };
export const AgentNode: Story = { args: { role: "agent", kind: "agent" } };
export const Mini: Story = { args: { size: "mini" } };

export const AllRoles: Story = {
  tags: ["visual"],
  render: (args) => (
    <div className="flex flex-col gap-3">
      {(["mini", "large"] as const).map((size) => (
        <div key={size} className="flex gap-2">
          {STEP_ROLES.map((role) => (
            <FlowNode key={role} {...args} role={role} size={size} label={`${role} ${size}`} />
          ))}
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("img", { name: "agent large" })).toBeVisible();
  },
};
