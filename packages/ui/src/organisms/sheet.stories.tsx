import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { expect, userEvent, waitFor, within } from "storybook/test";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./sheet";

const s = organismsSamples.de.sheet;

type Args = { side: "top" | "right" | "bottom" | "left"; defaultOpen?: boolean };

function Demo({ side, defaultOpen }: Args) {
  return (
    <Sheet {...(defaultOpen === undefined ? {} : { defaultOpen })}>
      <SheetTrigger asChild>
        <Button variant="outline">{s.trigger}</Button>
      </SheetTrigger>
      <SheetContent side={side} closeLabel={s.close}>
        <SheetHeader>
          <SheetTitle>{s.title}</SheetTitle>
          <SheetDescription>{s.description}</SheetDescription>
        </SheetHeader>
        <p className="px-4 text-sm">{s.body}</p>
        <SheetFooter>
          <Button variant="outline">{s.close}</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

const meta = {
  title: "Organisms/Sheet",
  component: Demo,
  args: { side: "right" },
  argTypes: { side: { control: "inline-radio", options: ["top", "right", "bottom", "left"] } },
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Right: Story = { args: { defaultOpen: true }, tags: ["visual"] };

export const Left: Story = { args: { defaultOpen: true, side: "left" }, tags: ["visual"] };

export const Bottom: Story = { args: { defaultOpen: true, side: "bottom" }, tags: ["visual"] };

export const EscapeClosesAndRestoresFocus: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: s.trigger });
    await userEvent.click(trigger);
    const opened = await body.findByRole("dialog", { name: s.title });
    await waitFor(() => expect(opened).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
