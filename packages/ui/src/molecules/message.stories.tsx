import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppMark } from "../atoms/app-mark";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from "./message";

const s = moleculesBSamples.de.messages;

const bubble = "rounded-2xl bg-muted px-4 py-2.5";

const meta = {
  title: "Molecules/Message",
  component: Message,
  tags: ["visual"],
  args: { align: "start" },
  argTypes: { align: { control: "inline-radio", options: ["start", "end"] } },
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
  render: (args) => (
    <Message {...args}>
      <MessageAvatar>
        <AppMark size="md" />
      </MessageAvatar>
      <MessageContent>
        <MessageHeader>{s.assistant}</MessageHeader>
        <div className={bubble}>{s.answer}</div>
        <MessageFooter>{s.time}</MessageFooter>
      </MessageContent>
    </Message>
  ),
} satisfies Meta<typeof Message>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Assistant: Story = {};

export const Own: Story = {
  args: { align: "end" },
  render: (args) => (
    <Message {...args}>
      <MessageContent>
        <div className={bubble}>{s.question}</div>
        <MessageFooter>{`${s.time} · ${s.seen}`}</MessageFooter>
      </MessageContent>
    </Message>
  ),
};

export const LongText: Story = {
  render: (args) => (
    <Message {...args}>
      <MessageAvatar>
        <AppMark size="md" />
      </MessageAvatar>
      <MessageContent>
        <MessageHeader>{s.assistant}</MessageHeader>
        <div className={bubble}>{s.long}</div>
      </MessageContent>
    </Message>
  ),
};

export const Conversation: Story = {
  render: () => (
    <MessageGroup className="gap-6">
      <Message align="end">
        <MessageContent>
          <MessageHeader>{s.you}</MessageHeader>
          <div className={bubble}>{s.question}</div>
        </MessageContent>
      </Message>
      <Message>
        <MessageAvatar>
          <AppMark size="md" />
        </MessageAvatar>
        <MessageContent>
          <MessageHeader>{s.assistant}</MessageHeader>
          <div className={bubble}>{s.answer}</div>
          <div className={bubble}>{s.long}</div>
          <MessageFooter>{s.time}</MessageFooter>
        </MessageContent>
      </Message>
    </MessageGroup>
  ),
};
