import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppMark } from "./app-mark";

const meta = {
  title: "Atoms/AppMark",
  component: AppMark,
  tags: ["visual"],
  args: { size: "md" },
  argTypes: { size: { control: "select", options: ["xs", "sm", "md", "lg"] } },
} satisfies Meta<typeof AppMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const AllSizes: Story = {
  render: () => (
    <div className="flex items-end gap-3">
      <AppMark size="xs" />
      <AppMark size="sm" />
      <AppMark size="md" />
      <AppMark size="lg" />
    </div>
  ),
};
