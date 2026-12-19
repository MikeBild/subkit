import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { TelegramOffer } from "./telegram-offer";

const meta = {
  title: "Features/Chat/TelegramOffer",
  component: TelegramOffer,
  decorators: [withI18n],
  args: { onClose: fn() },
} satisfies Meta<typeof TelegramOffer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Offer: Story = {
  tags: ["visual"],
  play: async ({ canvas, args }) => {
    await expect(canvas.getByTestId("chat-telegram-offer-open")).toHaveAttribute(
      "href",
      expect.stringContaining("/settings/telegram"),
    );
    await userEvent.click(canvas.getByTestId("chat-telegram-offer-dismiss"));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
