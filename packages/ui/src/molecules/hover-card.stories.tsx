import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "./hover-card";

const s = moleculesASamples.de.hover;

const meta = {
  title: "Molecules/HoverCard",
  component: HoverCard,
  args: { openDelay: 0, closeDelay: 0 },
  render: (args) => (
    <div className="flex h-48 items-start justify-center pt-4">
      <HoverCard {...args}>
        <HoverCardTrigger href="#workflow" className="text-sm font-medium underline">
          {s.trigger}
        </HoverCardTrigger>
        <HoverCardContent>
          <p className="text-sm font-semibold">{s.title}</p>
          <p className="mt-1 text-xs text-muted-foreground">{s.body}</p>
          <p className="mt-2 text-xs">{s.last}</p>
        </HoverCardContent>
      </HoverCard>
    </div>
  ),
} satisfies Meta<typeof HoverCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = { tags: ["visual"], args: { defaultOpen: true } };

export const HoverOpens: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.hover(within(canvasElement).getByText(s.trigger));
    await waitFor(() => expect(body.getByText(s.last)).toBeVisible());
  },
};
