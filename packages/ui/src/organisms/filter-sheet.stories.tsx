import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { Checkbox } from "@ui/atoms/checkbox";
import { Label } from "@ui/atoms/label";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { FilterSheet } from "./filter-sheet";

const s = organismsSamples.de.filterSheet;

type Args = {
  initiallyOpen: boolean;
  options: readonly string[];
  withFooter: boolean;
  onApply: () => void;
};

function Demo({ initiallyOpen, options, withFooter, onApply }: Args) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {s.trigger}
      </Button>
      <FilterSheet
        open={open}
        onOpenChange={setOpen}
        title={s.title}
        testId="filter-sheet"
        footer={
          withFooter ? (
            <>
              <Button variant="ghost">{s.reset}</Button>
              <Button
                onClick={() => {
                  onApply();
                  setOpen(false);
                }}
              >
                {s.apply}
              </Button>
            </>
          ) : undefined
        }
      >
        <fieldset className="grid gap-3">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">{s.connector}</legend>
          {options.map((option) => (
            <div key={option} className="flex items-center gap-2">
              <Checkbox id={`connector-${option}`} />
              <Label htmlFor={`connector-${option}`}>{option}</Label>
            </div>
          ))}
        </fieldset>
      </FilterSheet>
    </>
  );
}

const meta = {
  title: "Organisms/FilterSheet",
  component: Demo,
  args: { initiallyOpen: false, options: s.options, withFooter: true, onApply: fn() },
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = { args: { initiallyOpen: true }, tags: ["visual"] };

export const WithoutFooter: Story = {
  args: { initiallyOpen: true, withFooter: false },
  tags: ["visual"],
};

export const ManyOptions: Story = {
  args: {
    initiallyOpen: true,
    options: [
      ...s.options,
      ...s.options.map((option) => `${option} 2`),
      ...s.options.map((option) => `${option} 3`),
    ],
  },
  tags: ["visual"],
};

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

export const ApplyCloses: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: s.trigger }));
    const sheet = await body.findByRole("dialog", { name: s.title });
    await userEvent.click(within(sheet).getByRole("checkbox", { name: s.options[0] ?? "" }));
    await userEvent.click(within(sheet).getByRole("button", { name: s.apply }));
    await expect(args.onApply).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
  },
};
