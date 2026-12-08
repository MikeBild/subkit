import type { Meta, StoryObj } from "@storybook/react-vite";
import { StatusDot } from "./status-dot";

const meta = {
  title: "Atoms/StatusDot",
  component: StatusDot,
  tags: ["visual"],
  args: { tone: "success" },
  argTypes: {
    tone: { control: "select", options: ["success", "warning", "danger", "info", "neutral"] },
  },
} satisfies Meta<typeof StatusDot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Success: Story = {};

export const Pulsing: Story = { args: { tone: "info", pulse: true } };

export const AllTones: Story = {
  render: () => (
    <div className="flex gap-3">
      <StatusDot tone="success" />
      <StatusDot tone="warning" />
      <StatusDot tone="danger" />
      <StatusDot tone="info" />
      <StatusDot tone="neutral" />
    </div>
  ),
};
