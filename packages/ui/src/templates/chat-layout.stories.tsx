import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { de } from "@ui/i18n/de";
import { DetailsPanel } from "@ui/organisms/details-panel";
import { GroupedList, GroupedListItem } from "@ui/organisms/grouped-list";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { ChatColumn, ChatLayout } from "./chat-layout";

function Harness({ list = true, details = true }: { list?: boolean; details?: boolean }) {
  const [listOpen, setListOpen] = useState(list);
  const [detailsOpen, setDetailsOpen] = useState(details);
  return (
    <div className="h-[32rem] border">
      <ChatLayout
        listOpen={listOpen}
        detailsOpen={detailsOpen}
        onDismiss={() => {
          setListOpen(false);
          setDetailsOpen(false);
        }}
        list={
          <GroupedList
            label="Unterhaltungen"
            groups={[
              { id: "today", label: "Heute", items: ["Rechnungen nach Drive", "Offene Issues"] },
            ]}
            itemKey={(item) => item}
            renderItem={(item) => <GroupedListItem title={item} onSelect={() => {}} />}
          />
        }
        bar={
          <>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={listOpen}
              onClick={() => setListOpen(!listOpen)}
            >
              Liste
            </Button>
            <span className="flex-1 truncate text-sm font-semibold">Rechnungen nach Drive</span>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={detailsOpen}
              onClick={() => setDetailsOpen(!detailsOpen)}
            >
              Details
            </Button>
          </>
        }
        details={
          <DetailsPanel
            onClose={() => setDetailsOpen(false)}
            sections={[
              { id: "resume", title: "Zum Fortsetzen", content: "Wartet auf die Verbindung." },
            ]}
          />
        }
      >
        <ChatColumn className="py-6">
          <p className="text-sm">Nachrichten …</p>
        </ChatColumn>
      </ChatLayout>
    </div>
  );
}

const meta = {
  title: "Templates/ChatLayout",
  component: Harness,
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ThreeColumns: Story = { tags: ["visual"] };
export const ColumnOnly: Story = { args: { list: false, details: false } };

export const Collapse: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: de.details.close }));
    await expect(canvas.queryByRole("complementary")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Liste" }));
    await expect(canvas.queryByRole("navigation", { name: "Unterhaltungen" })).toBeNull();
  },
};

export const PhoneOverlay: Story = {
  args: { details: false },
  tags: ["visual"],
  globals: { viewport: { value: "phone", isRotated: false } },
};
