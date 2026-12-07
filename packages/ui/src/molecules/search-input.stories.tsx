import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { SearchInput } from "./search-input";

const s = moleculesBSamples.de.search;

const meta = {
  title: "Molecules/SearchInput",
  component: SearchInput,
  args: { value: "", label: s.label, onChange: fn() },
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
  render: function Render(args) {
    const [value, setValue] = useState(args.value);
    return (
      <SearchInput
        {...args}
        value={value}
        onChange={(next) => {
          setValue(next);
          args.onChange(next);
        }}
      />
    );
  },
} satisfies Meta<typeof SearchInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const WithQuery: Story = { args: { value: s.query }, tags: ["visual"] };

export const Typing: Story = {
  play: async ({ args, canvasElement }) => {
    const input = within(canvasElement).getByRole("searchbox", { name: s.label });
    await userEvent.type(input, s.query);
    await expect(input).toHaveValue(s.query);
    await expect(args.onChange).toHaveBeenCalledTimes(s.query.length);
    await expect(args.onChange).toHaveBeenLastCalledWith(s.query);
  },
};

export const Clear: Story = {
  args: { value: s.query },
  play: async ({ args, canvasElement }) => {
    const input = within(canvasElement).getByRole("searchbox", { name: s.label });
    await userEvent.clear(input);
    await expect(input).toHaveValue("");
    await expect(args.onChange).toHaveBeenLastCalledWith("");
  },
};
