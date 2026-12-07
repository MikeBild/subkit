import type { Meta, StoryObj } from "@storybook/react-vite";
import { RotateCcw } from "lucide-react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { Button } from "../atoms/button";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

const s = moleculesBSamples.de.tooltip;

const meta = {
  title: "Molecules/Tooltip",
  component: Tooltip,
  decorators: [
    (Story) => (
      <div className="flex min-h-32 items-center justify-center">
        <Story />
      </div>
    ),
  ],
  render: (args) => (
    <Tooltip {...args}>
      <TooltipTrigger asChild>
        <Button variant="outline" size="icon" aria-label={s.trigger}>
          <RotateCcw aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{s.content}</TooltipContent>
    </Tooltip>
  ),
} satisfies Meta<typeof Tooltip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = { tags: ["visual"], args: { defaultOpen: true } };

export const LongText: Story = {
  tags: ["visual"],
  args: { defaultOpen: true },
  render: (args) => (
    <Tooltip {...args}>
      <TooltipTrigger asChild>
        <Button variant="outline">{s.trigger}</Button>
      </TooltipTrigger>
      <TooltipContent>{s.long}</TooltipContent>
    </Tooltip>
  ),
};

export const TabFocusShows: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.tab();
    await expect(within(canvasElement).getByRole("button", { name: s.trigger })).toHaveFocus();
    await expect(await body.findByRole("tooltip")).toHaveTextContent(s.content);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("tooltip")).toBeNull());
  },
};

export const HoverShows: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.hover(within(canvasElement).getByRole("button", { name: s.trigger }));
    await expect(await body.findByRole("tooltip")).toHaveTextContent(s.content);
  },
};
