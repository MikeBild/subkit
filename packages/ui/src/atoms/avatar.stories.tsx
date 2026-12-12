import type { Meta, StoryObj } from "@storybook/react-vite";
import { atomsSamples } from "../i18n/samples/atoms";
import { Avatar, AvatarFallback, AvatarImage } from "./avatar";

const s = atomsSamples.de.avatar;

const meta = {
  title: "Atoms/Avatar",
  component: Avatar,
  tags: ["visual"],
  args: { size: "default" },
  argTypes: { size: { control: "select", options: ["sm", "default", "lg"] } },
  render: (args) => (
    <Avatar {...args}>
      <AvatarFallback>{s.initials}</AvatarFallback>
    </Avatar>
  ),
} satisfies Meta<typeof Avatar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Fallback: Story = {};

export const Small: Story = { args: { size: "sm" } };

export const Large: Story = { args: { size: "lg" } };

export const BrokenImage: Story = {
  render: (args) => (
    <Avatar {...args}>
      <AvatarImage src="/missing-avatar.png" alt={s.alt} />
      <AvatarFallback>{s.initials}</AvatarFallback>
    </Avatar>
  ),
};
