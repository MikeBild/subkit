import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { storyText, withI18n } from "@/lib/story-i18n";
import { DECLINED_SAVE_USAGE } from "../model/declined-save-fixture";
import { UsageMeter } from "./usage-meter";

const meta = {
  title: "Features/Chat/UsageMeter",
  component: UsageMeter,
  decorators: [withI18n],
  args: { usage: DECLINED_SAVE_USAGE },
} satisfies Meta<typeof UsageMeter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Thousands: Story = {
  tags: ["visual"],
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("chat-usage")).toHaveTextContent(
      storyText(globals, "chat.usage.tokens", {
        amount: storyText(globals, "chat.usage.thousand", { value: "145" }),
      }),
    );
  },
};

export const Millions: Story = {
  tags: ["visual"],
  args: { usage: { ...DECLINED_SAVE_USAGE, tokens: 2_400_000, cost: null } },
};

export const Empty: Story = {
  args: { usage: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId("chat-usage")).toBeNull();
  },
};
