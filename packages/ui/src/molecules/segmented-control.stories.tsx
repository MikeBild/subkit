import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { SegmentedControl } from "./segmented-control";

const s = moleculesBSamples.de.segmented;
const label = (value: string) => s.options.find((option) => option.value === value)?.label ?? value;

const meta = {
  title: "Molecules/SegmentedControl",
  component: SegmentedControl,
  args: { options: s.options, value: "week", label: s.label, onValueChange: fn() },
  parameters: { a11y: { test: "todo" } },
  render: function Render(args) {
    const [value, setValue] = useState(args.value);
    return (
      <SegmentedControl
        {...args}
        value={value}
        onValueChange={(next) => {
          setValue(next);
          args.onValueChange(next);
        }}
      />
    );
  },
} satisfies Meta<typeof SegmentedControl>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const ClickSelects: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const option = canvas.getByRole("radio", { name: label("month") });
    await userEvent.click(option);
    await expect(args.onValueChange).toHaveBeenCalledWith("month");
    await expect(option).toHaveAttribute("data-state", "on");
  },
};

export const KeyboardSelects: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(canvas.getByRole("radio", { name: label("week") })).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    const first = canvas.getByRole("radio", { name: label("today") });
    await expect(first).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect(args.onValueChange).toHaveBeenCalledWith("today");
    await expect(first).toHaveAttribute("data-state", "on");
  },
};

export const SelectedStaysSelected: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("radio", { name: label("week") }));
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ args, canvasElement }) => {
    const option = within(canvasElement).getByRole("radio", { name: label("month") });
    await expect(option).toBeDisabled();
    await userEvent.click(option, { pointerEventsCheck: 0 });
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

export const ManyOptions: Story = {
  args: { options: s.many, value: "failed" },
  decorators: [
    (Story) => (
      <div className="max-w-xs">
        <Story />
      </div>
    ),
  ],
};

export const Wrapped: Story = {
  args: { options: s.many, value: "waiting", wrap: true },
  tags: ["visual"],
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
};
