import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { atomsSamples } from "../i18n/samples/atoms";
import { Input } from "./input";
import { Label } from "./label";

const s = atomsSamples.de.input;

const meta = {
  title: "Atoms/Input",
  component: Input,
  args: { id: "workflow-name", placeholder: s.placeholder, onChange: fn() },
  render: (args) => (
    <div className="grid w-80 gap-2">
      <Label htmlFor={args.id}>{s.label}</Label>
      <Input {...args} />
    </div>
  ),
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const Filled: Story = { args: { defaultValue: s.value } };

export const Disabled: Story = { args: { disabled: true, defaultValue: s.value } };

export const Invalid: Story = { args: { "aria-invalid": true, defaultValue: s.invalid } };

export const LongText: Story = {
  args: { defaultValue: `${s.invalid} · ${s.value} · ${s.invalid}` },
};

export const Typing: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole("textbox", { name: s.label });
    await userEvent.type(field, s.value);
    await expect(field).toHaveValue(s.value);
    await expect(args.onChange).toHaveBeenCalled();
  },
};
