import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { Unplug } from "lucide-react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";

const s = organismsSamples.de.alertDialog;

type Args = { size: "default" | "sm"; onAction: () => void; defaultOpen?: boolean };

function Demo({ size, onAction, defaultOpen }: Args) {
  return (
    <AlertDialog {...(defaultOpen === undefined ? {} : { defaultOpen })}>
      <AlertDialogTrigger asChild>
        <Button variant="outline">{s.trigger}</Button>
      </AlertDialogTrigger>
      <AlertDialogContent size={size}>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <Unplug aria-hidden />
          </AlertDialogMedia>
          <AlertDialogTitle>{s.title}</AlertDialogTitle>
          <AlertDialogDescription>{s.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{s.cancel}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onAction}>
            {s.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const meta = {
  title: "Organisms/AlertDialog",
  component: Demo,
  args: { size: "default", onAction: fn() },
  argTypes: { size: { control: "inline-radio", options: ["default", "sm"] } },
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = { args: { defaultOpen: true }, tags: ["visual"] };

export const Small: Story = { args: { defaultOpen: true, size: "sm" }, tags: ["visual"] };

export const EscapeClosesAndRestoresFocus: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: s.trigger });
    await userEvent.click(trigger);
    const opened = await body.findByRole("alertdialog", { name: s.title });
    await waitFor(() => expect(opened).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const ActionConfirms: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: s.trigger }));
    await userEvent.click(await body.findByRole("button", { name: s.action }));
    await expect(args.onAction).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(body.queryByRole("alertdialog")).toBeNull());
  },
};
