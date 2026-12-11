import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { chatModelSelection } from "../model/chat-models";
import { ChatModelPicker } from "./chat-model-picker";

const models = [
  { model: "gpt-6.2-astra", name: "GPT-6.2 Astra", provider: "openai", checked: null },
  { model: "claude-opus-5-5", name: "Claude Opus 5.5", provider: "anthropic", checked: true },
  { model: "gpt-5.6-sol", name: "GPT-5.6 Sol", provider: "openai", checked: false },
];

const meta = {
  title: "Features/Chat/ChatModelPicker",
  component: ChatModelPicker,
  decorators: [
    withI18n,
    (Story) => (
      <div className="flex h-12 items-center justify-end gap-2 border-t px-3">
        <Story />
      </div>
    ),
  ],
  args: {
    selection: chatModelSelection(models, null),
    onChange: fn(),
  },
} satisfies Meta<typeof ChatModelPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Choice: Story = {
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByTestId("chat-composer-model");
    await expect(trigger).toHaveTextContent("GPT-6.2 Astra");
    await expect(trigger).toHaveAttribute("title", "gpt-6.2-astra");
  },
};

export const ChosenModel: Story = {
  args: { selection: chatModelSelection(models, "claude-opus-5-5") },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("chat-composer-model")).toHaveTextContent(
      "Claude Opus 5.5",
    );
  },
};

export const SingleModel: Story = {
  args: { selection: chatModelSelection([models[1]!], null) },
  play: async ({ canvasElement }) => {
    const label = within(canvasElement).getByTestId("chat-composer-model");
    await expect(label.tagName).toBe("SPAN");
    await expect(label).toHaveTextContent("Claude Opus 5.5");
  },
};

export const WithoutChatRoute: Story = {
  args: { selection: chatModelSelection(undefined, "gpt-6.2-astra"), onChange: undefined },
};
