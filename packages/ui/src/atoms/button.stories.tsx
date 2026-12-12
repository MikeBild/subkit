import type { Meta, StoryObj } from "@storybook/react-vite";
import { Plus } from "lucide-react";
import { expect, fn, userEvent, within } from "storybook/test";
import { atomsSamples } from "../i18n/samples/atoms";
import { Button } from "./button";

const s = atomsSamples.de;

const meta = {
  title: "Atoms/Button",
  component: Button,
  args: { children: s.save, onClick: fn() },
  argTypes: {
    variant: {
      control: "select",
      options: ["default", "secondary", "outline", "ghost", "destructive", "link"],
    },
    size: { control: "select", options: ["default", "sm", "xs", "lg", "icon"] },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {};

export const Secondary: Story = { args: { variant: "outline", children: s.saveOnly } };

export const Destructive: Story = { args: { variant: "destructive", children: s.delete } };

export const WithIcon: Story = {
  args: {
    children: (
      <>
        <Plus aria-hidden />
        {s.newItem}
      </>
    ),
  },
};

export const Disabled: Story = { args: { disabled: true } };

export const ClickFiresOnce: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: s.save }));
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};
