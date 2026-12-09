import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { Button } from "../atoms/button";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

const s = moleculesBSamples.de.popover;

const meta = {
  title: "Molecules/Popover",
  component: Popover,
  render: (args) => (
    <Popover {...args}>
      <PopoverTrigger asChild>
        <Button variant="outline">{s.trigger}</Button>
      </PopoverTrigger>
      <PopoverContent aria-label={s.title}>
        <div className="space-y-2">
          <p className="font-medium">{s.title}</p>
          <p className="text-sm text-muted-foreground">{s.body}</p>
          <Button size="sm" variant="secondary">
            {s.action}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  ),
} satisfies Meta<typeof Popover>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = { args: { defaultOpen: true }, tags: ["visual"] };

export const OpenAndEscape: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: s.trigger });
    await userEvent.click(trigger);
    const dialog = await body.findByRole("dialog", { name: s.title });
    await waitFor(() => expect(dialog).toBeVisible());
    await expect(within(dialog).getByText(s.body)).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await expect(trigger).toHaveFocus();
  },
};
