import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { Bubble, BubbleContent, BubbleGroup, BubbleReactions } from "./bubble";

const s = moleculesASamples.de.chat;

const meta = {
  title: "Molecules/Bubble",
  component: Bubble,
  args: { variant: "default", align: "start" },
  argTypes: {
    variant: {
      control: "select",
      options: [
        "default",
        "question",
        "secondary",
        "muted",
        "tinted",
        "outline",
        "ghost",
        "destructive",
      ],
    },
    align: { control: "inline-radio", options: ["start", "end"] },
  },
  render: (args) => (
    <Bubble {...args}>
      <BubbleContent>{s.answer}</BubbleContent>
    </Bubble>
  ),
} satisfies Meta<typeof Bubble>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { tags: ["visual"] };

export const Question: Story = { tags: ["visual"], args: { variant: "question" } };

export const Secondary: Story = { tags: ["visual"], args: { variant: "secondary", align: "end" } };

export const Destructive: Story = {
  tags: ["visual"],
  args: { variant: "destructive" },
  parameters: { a11y: { test: "todo" } },
};

export const Conversation: Story = {
  tags: ["visual"],
  render: () => (
    <BubbleGroup className="max-w-xl">
      <Bubble variant="secondary" align="end">
        <BubbleContent>{s.question}</BubbleContent>
      </Bubble>
      <Bubble variant="muted">
        <BubbleContent>{s.answer}</BubbleContent>
      </Bubble>
      <Bubble variant="question">
        <BubbleContent>{s.follow}</BubbleContent>
      </Bubble>
      <Bubble variant="secondary" align="end">
        <BubbleContent>{s.reply}</BubbleContent>
      </Bubble>
    </BubbleGroup>
  ),
};

export const LongText: Story = {
  tags: ["visual"],
  args: { variant: "muted" },
  render: (args) => (
    <Bubble {...args}>
      <BubbleContent>{s.long}</BubbleContent>
    </Bubble>
  ),
};

export const WithReactions: Story = {
  tags: ["visual"],
  render: (args) => (
    <div className="pb-6">
      <Bubble {...args}>
        <BubbleContent>{s.answer}</BubbleContent>
        <BubbleReactions>
          <span role="img" aria-label={s.reaction}>
            👍
          </span>
        </BubbleReactions>
      </Bubble>
    </div>
  ),
};

const onPick = fn();

export const AsButton: Story = {
  args: { variant: "outline" },
  render: (args) => (
    <Bubble {...args}>
      <BubbleContent asChild>
        <button type="button" onClick={onPick}>
          {s.reply}
        </button>
      </BubbleContent>
    </Bubble>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: s.reply }));
    await expect(onPick).toHaveBeenCalledTimes(1);
  },
};
