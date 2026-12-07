import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import type { Conversation } from "@/api/client";
import { translate } from "@/lib/i18n";
import { withI18n } from "@/lib/story-i18n";
import { ConversationList } from "./conversation-list";

const NOW = new Date("2026-12-05T15:00:00");

const conversation = (
  id: string,
  title: string,
  at: string,
  extra: Partial<Conversation> = {},
): Conversation => ({
  id,
  tenant_id: "tenant",
  target_workflow_id: null,
  target_connector_id: null,
  status: "active",
  owner_id: "user",
  model: null,
  title,
  created_at: at,
  updated_at: at,
  last_activity_at: at,
  ...extra,
});

const CONVERSATIONS = [
  conversation("c1", "Rechnungen aus Gmail ablegen", "2026-12-05T14:20:00"),
  conversation("c2", "Weekly report for the team", "2026-12-05T09:10:00", { visibility: "team" }),
  conversation("c3", "Preisseite beobachten", "2026-12-04T17:00:00", {
    outcome: "awaiting_you",
  }),
  conversation("c4", "Offene Jira-Tickets", "2026-12-04T08:00:00"),
  conversation("c5", "Stripe-Zugang freischalten", "2026-12-01T08:00:00"),
  conversation("c6", "Analytics-Zahlen per Mail", "2026-11-20T08:00:00"),
];

const meta = {
  title: "Features/Chat/ConversationList",
  component: ConversationList,
  decorators: [
    withI18n,
    (Story) => (
      <div className="flex h-[36rem] w-68 flex-col border-r">
        <Story />
      </div>
    ),
  ],
  args: {
    conversations: CONVERSATIONS,
    activeId: "c1",
    onSelect: fn(),
    onNew: fn(),
    search: "",
    onSearch: fn(),
    pinned: new Set(["c4"]),
    onTogglePin: fn(),
    onToggleHide: fn(),
    showHidden: false,
    hiddenCount: 2,
    onToggleHidden: fn(),
    now: NOW,
  },
} satisfies Meta<typeof ConversationList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Grouped: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: "Angeheftet" })).toBeVisible();
    await expect(canvas.getByRole("heading", { name: "Wartet auf dich" })).toBeVisible();
    await expect(canvas.getByRole("heading", { name: "Heute" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: /^Rechnungen aus Gmail/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  },
};

export const SelectAndPin: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /^Weekly report/ }));
    await expect(args.onSelect).toHaveBeenCalledWith("c2");
    await userEvent.click(canvas.getByTestId("conversation-item-0-menu"));
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByRole("menuitem", { name: "Anheften" }));
    await waitFor(() => expect(args.onTogglePin).toHaveBeenCalledWith("c1"));
  },
};

export const Search: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByTestId("conversation-search"), "R");
    await expect(args.onSearch).toHaveBeenCalledWith("R");
    await userEvent.click(canvas.getByTestId("conversation-new"));
    await expect(args.onNew).toHaveBeenCalled();
  },
};

export const NoMatch: Story = { args: { conversations: [], search: "xyz", hiddenCount: 0 } };

export const Hidden: Story = {
  tags: ["visual"],
  args: { conversations: CONVERSATIONS.slice(4), showHidden: true, pinned: new Set() },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId("conversation-toggle-hidden"));
    await expect(args.onToggleHidden).toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: {
    conversations: [],
    failed: { title: translate("de", "chat.list.loadFailed"), onRetry: fn() },
  },
};

export const Loading: Story = { args: { conversations: [], hiddenCount: 0, loading: true } };
