import type { Meta, StoryObj } from "@storybook/react-vite";
import { Bold, Pin } from "lucide-react";
import { expect, fn, userEvent, within } from "storybook/test";
import { atomsSamples } from "../i18n/samples/atoms";
import { Toggle } from "./toggle";

const s = atomsSamples.de.toggle;

const meta = {
  title: "Atoms/Toggle",
  component: Toggle,
  args: { "aria-label": s.pin, children: <Pin aria-hidden />, onPressedChange: fn() },
  argTypes: {
    variant: { control: "select", options: ["default", "outline"] },
    size: { control: "select", options: ["default", "sm", "lg"] },
  },
} satisfies Meta<typeof Toggle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Off: Story = {};

export const On: Story = { args: { defaultPressed: true } };

export const Outline: Story = { args: { variant: "outline" } };

export const WithText: Story = {
  args: {
    "aria-label": undefined,
    children: (
      <>
        <Bold aria-hidden />
        {s.bold}
      </>
    ),
  },
};

export const Disabled: Story = { args: { disabled: true } };

export const PressToggles: Story = {
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole("button", { name: s.pin });
    await userEvent.click(button);
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await userEvent.keyboard(" ");
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(args.onPressedChange).toHaveBeenCalledTimes(2);
  },
};
