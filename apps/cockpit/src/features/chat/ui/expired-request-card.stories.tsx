import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { storyText, withI18n } from "@/lib/story-i18n";
import type { ExpiredRequest } from "../model/expired-request";
import { ChatExpiredRequestCard } from "./expired-request-card";

const approval: ExpiredRequest = { question: null };
const choice: ExpiredRequest = { question: "Which weather source should I use?" };

const meta = {
  title: "Features/Chat/ExpiredRequestCard",
  component: ChatExpiredRequestCard,
  decorators: [withI18n],
  args: { request: approval, busy: false, onAskAgain: fn(), testId: "expired" },
} satisfies Meta<typeof ChatExpiredRequestCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ExpiredApproval: Story = {};

export const ExpiredApprovalEnglish: Story = { globals: { locale: "en" } };

export const ExpiredChoice: Story = { args: { request: choice } };

export const ExpiredChoiceEnglish: Story = {
  args: { request: choice },
  globals: { locale: "en" },
};

export const AskAgainPending: Story = { args: { request: choice, busy: true } };

function AskAgainFlow({ onAskAgain }: { onAskAgain: (request: ExpiredRequest) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <ChatExpiredRequestCard
      request={choice}
      busy={busy}
      onAskAgain={(request) => {
        onAskAgain(request);
        setBusy(true);
      }}
      testId="expired"
    />
  );
}

export const AsksAgainOnce: Story = {
  args: { request: choice },
  render: (args) => <AskAgainFlow onAskAgain={args.onAskAgain} />,
  play: async ({ canvasElement, args, globals }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole("button", { name: storyText(globals, "chat.askAgain.action") });
    await userEvent.click(button);
    await expect(args.onAskAgain).toHaveBeenCalledWith(choice);
    await expect(button).toBeDisabled();
  },
};
