import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { uiDicts } from "@ui/lib/ui-context";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { ConfirmDialog, type ConfirmDialogProps } from "./confirm-dialog";

const s = organismsSamples.de.confirm;
const t = uiDicts.de;

function ConfirmByVerb(props: Extract<ConfirmDialogProps, { verb: string }>) {
  return <ConfirmDialog {...props} />;
}

const meta = {
  title: "Organisms/ConfirmDialog",
  component: ConfirmByVerb,
  args: {
    object: s.object,
    verb: s.verb,
    consequence: s.consequence,
    destructive: true,
    onConfirm: fn(),
    onOpenChange: fn(),
    testId: "confirm",
    trigger: <Button variant="outline">{s.trigger}</Button>,
  },
} satisfies Meta<typeof ConfirmByVerb>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Destructive: Story = { args: { open: true }, tags: ["visual"] };

export const WithPoints: Story = { args: { open: true, points: s.points }, tags: ["visual"] };

export const PlainTitle: Story = {
  args: {
    open: true,
    destructive: false,
    confirmLabel: s.discard,
    consequence: s.plainConsequence,
  },
  render: (args) => (
    <ConfirmDialog
      title={s.title}
      consequence={args.consequence}
      confirmLabel={s.discard}
      open
      onConfirm={args.onConfirm}
      testId={args.testId}
    />
  ),
  tags: ["visual"],
};

export const Pending: Story = { args: { open: true, pending: true }, tags: ["visual"] };

export const LongObject: Story = {
  args: { open: true, object: s.longObject, points: s.points },
  tags: ["visual"],
};

export const EscapeClosesAndRestoresFocus: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: s.trigger });
    await userEvent.click(trigger);
    const opened = await body.findByRole("alertdialog");
    await waitFor(() => expect(opened).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const ConfirmRunsAndCloses: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: s.trigger }));
    await userEvent.click(await body.findByRole("button", { name: s.verb }));
    await expect(args.onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(body.queryByRole("alertdialog")).toBeNull());
  },
};

export const CancelDoesNothing: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: s.trigger }));
    await userEvent.click(await body.findByRole("button", { name: t.common.cancel }));
    await expect(args.onConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(body.queryByRole("alertdialog")).toBeNull());
  },
};
