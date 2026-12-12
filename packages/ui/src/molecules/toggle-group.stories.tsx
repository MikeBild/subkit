import type { Meta, StoryObj } from "@storybook/react-vite";
import { Bold, Code, Italic, LayoutGrid, List, Rows3 } from "lucide-react";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { ToggleGroup, ToggleGroupItem } from "./toggle-group";

const s = moleculesBSamples.de.toggle;

const meta = {
  title: "Molecules/ToggleGroup",
  component: ToggleGroup,
  args: { type: "single", defaultValue: "list", onValueChange: fn(), "aria-label": s.label },
  argTypes: {
    variant: { control: "inline-radio", options: ["default", "outline"] },
    orientation: { control: "inline-radio", options: ["horizontal", "vertical"] },
  },
  render: (args) => (
    <ToggleGroup {...args}>
      <ToggleGroupItem value="list" aria-label={s.list}>
        <List aria-hidden />
      </ToggleGroupItem>
      <ToggleGroupItem value="grid" aria-label={s.grid}>
        <LayoutGrid aria-hidden />
      </ToggleGroupItem>
      <ToggleGroupItem value="timeline" aria-label={s.timeline}>
        <Rows3 aria-hidden />
      </ToggleGroupItem>
    </ToggleGroup>
  ),
} satisfies Meta<typeof ToggleGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Single: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const grid = canvas.getByRole("radio", { name: s.grid });
    await userEvent.click(grid);
    await expect(grid).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByRole("radio", { name: s.list })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(args.onValueChange).toHaveBeenCalledWith("grid");
  },
};

export const KeyboardSingle: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(canvas.getByRole("radio", { name: s.list })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    const timeline = canvas.getByRole("radio", { name: s.timeline });
    await expect(timeline).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onValueChange).toHaveBeenCalledWith("timeline");
  },
};

export const Outline: Story = { tags: ["visual"], args: { variant: "outline", spacing: 0 } };

export const Multiple: Story = {
  render: () => (
    <ToggleGroup type="multiple" defaultValue={["bold"]} aria-label={s.formatLabel}>
      <ToggleGroupItem value="bold" aria-label={s.bold}>
        <Bold aria-hidden />
      </ToggleGroupItem>
      <ToggleGroupItem value="italic" aria-label={s.italic}>
        <Italic aria-hidden />
      </ToggleGroupItem>
      <ToggleGroupItem value="code" aria-label={s.code}>
        <Code aria-hidden />
      </ToggleGroupItem>
    </ToggleGroup>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const italic = canvas.getByRole("button", { name: s.italic });
    await userEvent.click(italic);
    await expect(italic).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByRole("button", { name: s.bold })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(italic);
    await expect(italic).toHaveAttribute("aria-pressed", "false");
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("radio", { name: s.grid })).toBeDisabled();
  },
};

export const Vertical: Story = { tags: ["visual"], args: { orientation: "vertical" } };
