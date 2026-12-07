import type { Meta, StoryObj } from "@storybook/react-vite";
import { deSamples as S } from "@ui/i18n/samples";
import type { FlowStep } from "@ui/lib/flow-vocabulary";
import { FlowChain } from "@ui/molecules/flow-chain";
import { Pin, Users } from "lucide-react";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { GroupedList, GroupedListItem } from "./grouped-list";

interface Conversation {
  id: string;
  title: string;
  time: string;
  steps: FlowStep[];
  pinned?: boolean;
  team?: boolean;
  waiting?: boolean;
}

const conversations: Record<string, Conversation[]> = {
  pinned: [
    {
      id: "c1",
      title: "Offene Issues · durableflow",
      time: "21:25",
      pinned: true,
      waiting: true,
      steps: [{ label: "Montags 07:00" }, { label: "GitHub" }, { label: "Eingang" }],
    },
  ],
  today: [
    {
      id: "c2",
      title: "Rechnungen nach Drive",
      time: "08:12",
      waiting: true,
      steps: [{ label: S.daily }, { label: "Mail" }, { label: "Drive" }],
    },
  ],
  yesterday: [
    {
      id: "c3",
      title: "Wettbewerber-Preise beobachten",
      time: "17:40",
      team: true,
      steps: [
        { label: "Montags 07:00" },
        { label: "Agent", role: "agent" },
        { label: "Websuche", role: "read" },
        { label: "Eingang", role: "write" },
      ],
    },
  ],
};

const select = fn();

function Harness({ empty = false }: { empty?: boolean }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState("c2");
  const [hidden, setHidden] = useState(false);
  const groups = [
    { id: "pinned", label: "Angeheftet", items: conversations.pinned ?? [] },
    { id: "today", label: "Heute", items: conversations.today ?? [] },
    { id: "yesterday", label: "Gestern", items: conversations.yesterday ?? [] },
  ].map((group) => ({
    ...group,
    items: empty
      ? []
      : group.items.filter((item) => item.title.toLowerCase().includes(q.toLowerCase())),
  }));
  return (
    <div className="h-96 w-72 border">
      <GroupedList
        label="Unterhaltungen"
        groups={groups}
        itemKey={(item) => item.id}
        search={{ value: q, onChange: setQ }}
        onLoadMore={fn()}
        hiddenCount={2}
        showHidden={hidden}
        onToggleHidden={() => setHidden(!hidden)}
        empty={<p className="px-2 text-sm text-muted-foreground">Kein Treffer.</p>}
        renderItem={(item) => (
          <GroupedListItem
            title={item.title}
            meta={item.time}
            active={item.id === active}
            onSelect={() => {
              setActive(item.id);
              select(item.id);
            }}
            lead={<FlowChain steps={item.steps} />}
            markers={
              <>
                {item.waiting ? (
                  <span className="size-2 rounded-full bg-accent" aria-hidden />
                ) : null}
                {item.pinned ? <Pin aria-hidden className="size-3 text-muted-foreground" /> : null}
                {item.team ? <Users aria-hidden className="size-3 text-muted-foreground" /> : null}
              </>
            }
          />
        )}
      />
    </div>
  );
}

const meta = {
  title: "Organisms/GroupedList",
  component: Harness,
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Conversations: Story = { tags: ["visual"] };

export const Empty: Story = {
  args: { empty: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("Kein Treffer.")).toBeVisible();
  },
};

export const SearchAndSelect: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox", { name: "Suchen" }), "preise");
    await expect(canvas.queryByRole("region", { name: "Heute" })).toBeNull();
    const item = canvas.getByRole("button", { name: /Wettbewerber-Preise/ });
    await userEvent.click(item);
    await expect(select).toHaveBeenCalledWith("c3");
    await expect(item).toHaveAttribute("aria-current", "page");
  },
};

export const HiddenToggle: Story = {
  play: async ({ canvasElement }) => {
    const toggle = within(canvasElement).getByRole("button", { name: "Ausgeblendet (2)" });
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
  },
};
