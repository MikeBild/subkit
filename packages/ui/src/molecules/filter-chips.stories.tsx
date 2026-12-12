import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { type FilterChip, FilterChips } from "./filter-chips";

const chips: FilterChip[] = [
  { id: "all", label: "Alle", count: 24, pressed: true, dot: "bg-foreground" },
  { id: "needs", label: "Braucht dich", count: 2, pressed: false, dot: "bg-destructive" },
  { id: "on", label: "Ein", count: 17, pressed: false, dot: "bg-success" },
  { id: "off", label: "Aus", count: 5, pressed: false, dot: "bg-muted-foreground" },
];

const meta = {
  title: "Molecules/FilterChips",
  component: FilterChips,
  args: { chips, label: "Filter", onChange: fn() },
} satisfies Meta<typeof FilterChips>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { tags: ["visual"] };

export const WithoutCounts: Story = {
  args: { chips: chips.map(({ count: _count, ...chip }) => chip) },
};

export const KeyboardSelect: Story = {
  render: (args) => {
    const [active, setActive] = useState("all");
    return (
      <FilterChips
        {...args}
        chips={chips.map((chip) => ({ ...chip, pressed: chip.id === active }))}
        onChange={(id) => {
          setActive(id);
          args.onChange(id);
        }}
      />
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await expect(args.onChange).toHaveBeenCalledWith("needs");
    await expect(canvas.getByRole("button", { name: /Braucht dich/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(canvas.getByRole("button", { name: /Alle/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  },
};
