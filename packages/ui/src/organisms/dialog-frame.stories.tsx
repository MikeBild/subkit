import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { cn } from "@ui/lib/utils";
import { expect, fn, userEvent, within } from "storybook/test";
import {
  DIALOG_BODY,
  DIALOG_DESCRIPTION,
  DIALOG_FOOT,
  DIALOG_FRAME,
  DIALOG_HEAD,
  DIALOG_NOTICE,
  DIALOG_TITLE,
  DialogBack,
  type DialogSize,
  DialogTitleRow,
  dialogWidthClass,
} from "./dialog-frame";

const s = organismsSamples.de.dialogFrame;

type Args = {
  title: string;
  size: DialogSize;
  error?: string;
  onBack?: () => void;
  onClose: () => void;
  disabled: boolean;
};

function Frame({ title, size, error, onBack, onClose, disabled }: Args) {
  return (
    <section
      aria-labelledby="frame-title"
      className={cn(
        "relative mx-auto w-full rounded-dialog border shadow-lg",
        dialogWidthClass(size),
        DIALOG_FRAME,
      )}
    >
      <div className={DIALOG_HEAD}>
        {onBack ? (
          <DialogBack label={s.back} onClick={onBack} disabled={disabled} testId="frame-back" />
        ) : null}
        <DialogTitleRow
          title={
            <h2 id="frame-title" className={DIALOG_TITLE}>
              {title}
            </h2>
          }
          closeLabel={s.close}
          onClose={onClose}
          disabled={disabled}
          testId="frame"
        />
        <p className={DIALOG_DESCRIPTION}>{s.description}</p>
      </div>
      {error ? (
        <p role="alert" className={cn(DIALOG_NOTICE, "text-sm text-destructive-ink")}>
          {error}
        </p>
      ) : null}
      <div className={DIALOG_BODY}>
        <p className="text-sm">{s.body}</p>
      </div>
      <div className={DIALOG_FOOT}>
        <Button disabled={disabled}>{s.save}</Button>
      </div>
    </section>
  );
}

const meta = {
  title: "Organisms/DialogFrame",
  component: Frame,
  args: { title: s.title, size: "default", onClose: fn(), disabled: false },
  argTypes: { size: { control: "inline-radio", options: ["default", "wide", "document"] } },
} satisfies Meta<typeof Frame>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { tags: ["visual"] };

export const Wide: Story = { args: { size: "wide" }, tags: ["visual"] };

export const Document: Story = { args: { size: "document" }, tags: ["visual"] };

export const WithBack: Story = {
  args: { onBack: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: s.back }));
    await expect(args.onBack).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole("button", { name: s.close }));
    await expect(args.onClose).toHaveBeenCalledTimes(1);
  },
};

export const WithError: Story = { args: { error: s.error }, tags: ["visual"] };

export const Disabled: Story = {
  args: { disabled: true, onBack: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: s.close })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: s.back })).toBeDisabled();
  },
};

export const LongTitle: Story = { args: { title: s.longTitle }, tags: ["visual"] };
