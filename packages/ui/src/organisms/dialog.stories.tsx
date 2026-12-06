import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { Input } from "@ui/atoms/input";
import { Label } from "@ui/atoms/label";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./dialog";

const s = organismsSamples.de.dialog;

type Args = {
  onSave: () => void;
  defaultOpen?: boolean;
  showCloseButton: boolean;
  footerClose: boolean;
};

function Demo({ onSave, defaultOpen, showCloseButton, footerClose }: Args) {
  return (
    <Dialog {...(defaultOpen === undefined ? {} : { defaultOpen })}>
      <DialogTrigger asChild>
        <Button variant="outline">{s.trigger}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={showCloseButton} closeLabel={s.close}>
        <DialogHeader>
          <DialogTitle>{s.title}</DialogTitle>
          <DialogDescription>{s.description}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="workflow-name">{s.field}</Label>
          <Input id="workflow-name" defaultValue={s.value} />
        </div>
        <DialogFooter showCloseButton={footerClose} closeLabel={s.close}>
          <DialogClose asChild>
            <Button onClick={onSave}>{s.save}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const meta = {
  title: "Organisms/Dialog",
  component: Demo,
  args: { onSave: fn(), showCloseButton: true, footerClose: false },
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = { args: { defaultOpen: true }, tags: ["visual"] };

export const WithFooterClose: Story = {
  args: { defaultOpen: true, showCloseButton: false, footerClose: true },
  tags: ["visual"],
};

export const EscapeClosesAndRestoresFocus: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: s.trigger });
    await userEvent.click(trigger);
    const dialog = await body.findByRole("dialog", { name: s.title });
    await expect(within(dialog).getByRole("textbox", { name: s.field })).toHaveValue(s.value);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const CloseButtonCloses: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: s.trigger });
    await userEvent.click(trigger);
    await userEvent.click(await body.findByRole("button", { name: s.close }));
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const SaveCallsBack: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: s.trigger }));
    await userEvent.click(await body.findByRole("button", { name: s.save }));
    await expect(args.onSave).toHaveBeenCalledTimes(1);
  },
};
