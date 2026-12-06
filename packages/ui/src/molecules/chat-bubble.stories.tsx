import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { ChatBubble } from "./chat-bubble";

const s = moleculesASamples.de.chat;

const meta = {
  title: "Molecules/ChatBubble",
  component: ChatBubble,
  tags: ["visual"],
  args: { children: s.answer },
  decorators: [(Story) => <div className="max-w-2xl">{Story()}</div>],
} satisfies Meta<typeof ChatBubble>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FromApp: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("SubKit:")).toHaveClass("sr-only");
  },
};

export const Answer: Story = { args: { answer: true, children: s.question } };

export const LongText: Story = { args: { children: s.long } };

export const Thread: Story = {
  render: () => (
    <>
      <ChatBubble answer>{s.question}</ChatBubble>
      <ChatBubble>{s.answer}</ChatBubble>
      <ChatBubble continued>{s.follow}</ChatBubble>
      <ChatBubble answer>{s.reply}</ChatBubble>
    </>
  ),
};
