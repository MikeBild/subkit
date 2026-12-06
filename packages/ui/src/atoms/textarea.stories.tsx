import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { atomsSamples } from "../i18n/samples/atoms";
import { Label } from "./label";
import { Textarea } from "./textarea";

const s = atomsSamples.de.textarea;

const meta = {
  title: "Atoms/Textarea",
  component: Textarea,
  args: { id: "task", placeholder: s.placeholder, onChange: fn() },
  render: (args) => (
    <div className="grid w-96 gap-2">
      <Label htmlFor={args.id}>{s.label}</Label>
      <Textarea {...args} />
    </div>
  ),
} satisfies Meta<typeof Textarea>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const LongText: Story = { args: { defaultValue: s.value } };

export const Disabled: Story = { args: { disabled: true, defaultValue: s.value } };

export const Invalid: Story = { args: { "aria-invalid": true } };

export const Typing: Story = {
  play: async ({ args, canvasElement }) => {
    const field = within(canvasElement).getByRole("textbox", { name: s.label });
    await userEvent.type(field, s.value);
    await expect(field).toHaveValue(s.value);
    await expect(args.onChange).toHaveBeenCalled();
  },
};
