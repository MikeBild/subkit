import type { Meta, StoryObj } from "@storybook/react-vite";
import { MoreHorizontal, RefreshCw, Trash2 } from "lucide-react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { IconButton } from "./icon-button";

const s = moleculesASamples.de.icon;

const meta = {
  title: "Molecules/IconButton",
  component: IconButton,
  args: {
    label: s.more,
    "data-testid": "icon-button",
    children: <MoreHorizontal />,
    onClick: fn(),
  },
  argTypes: { size: { control: "select", options: ["icon-xs", "icon-sm", "icon", "icon-lg"] } },
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole("button", { name: s.more });
    await userEvent.click(button);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};

export const TooltipOnFocus: Story = {
  args: { label: s.refresh, children: <RefreshCw /> },
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole("button", { name: s.refresh })).toHaveFocus();
    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() => expect(body.getByRole("tooltip")).toHaveTextContent(s.refresh));
  },
};

export const Destructive: Story = {
  args: { label: s.remove, variant: "destructive", size: "icon", children: <Trash2 /> },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: s.more })).toBeDisabled();
  },
};

export const TooltipOpen: Story = { tags: ["visual"], args: { tooltipOpen: true } };
