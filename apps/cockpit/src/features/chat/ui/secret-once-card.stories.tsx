import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { SecretOnceCard, SecretOnceView } from "./secret-once-card";

const secret = {
  id: "key-1",
  label: "claude-desktop",
  value: "wf_live_0123456789abcdef0123456789abcdef",
};

const meta = {
  title: "Features/Chat/SecretOnceCard",
  component: SecretOnceView,
  decorators: [withI18n],
  args: { secret, hidden: false, onHide: fn() },
} satisfies Meta<typeof SecretOnceView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Visible: Story = {};

export const Hidden: Story = { args: { hidden: true } };

export const HidesOnce: Story = {
  render: () => <SecretOnceCard secret={secret} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("chat-secret-once-hide"));
    await expect(canvas.queryByTestId("chat-secret-once-value")).toBeNull();
  },
};
