import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { translate } from "@/lib/i18n";
import { withI18n } from "@/lib/story-i18n";
import { ConversationHead } from "./conversation-head";

const meta = {
  title: "Features/Chat/ConversationHead",
  component: ConversationHead,
  decorators: [
    withI18n,
    (Story) => (
      <div className="flex h-12 items-center border-b px-3">
        <Story />
      </div>
    ),
  ],
  args: {
    headerText: "Rechnungen aus Gmail ablegen",
    badge: { label: "Wartet auf dich", state: "awaiting_input" },
    listOpen: true,
    onToggleList: fn(),
    onNew: fn(),
    playbook: false,
    detailsOpen: false,
    onToggleDetails: fn(),
    hasConversation: true,
    visibility: "team",
    summary: "Workflow gespeichert · zuletzt heute, 14:20",
    menuItems: [
      { label: "Umbenennen", testId: "chat-rename", onSelect: fn() },
      {
        label: translate("de", "chat.delete"),
        testId: "chat-delete",
        destructive: true,
        onSelect: fn(),
      },
    ],
  },
} satisfies Meta<typeof ConversationHead>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ListOpen: Story = { tags: ["visual"] };

export const ListClosed: Story = {
  tags: ["visual"],
  args: { listOpen: false, detailsOpen: true },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("chat-bar-new"));
    await expect(args.onNew).toHaveBeenCalled();
    await expect(canvas.getByTestId("chat-context-toggle")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  },
};

export const ToggleListAndDetails: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("conversation-list-trigger"));
    await expect(args.onToggleList).toHaveBeenCalled();
    await userEvent.click(canvas.getByTestId("chat-context-toggle"));
    await expect(args.onToggleDetails).toHaveBeenCalled();
  },
};

export const NewConversation: Story = {
  args: {
    headerText: "Neue Unterhaltung",
    badge: null,
    hasConversation: false,
    visibility: null,
    summary: null,
    menuItems: [],
  },
};
