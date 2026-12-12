import type { Meta, StoryObj } from "@storybook/react-vite";
import { Play } from "lucide-react";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { BusyButton } from "./busy-button";

const s = moleculesASamples.de.busy;

const meta = {
  title: "Molecules/BusyButton",
  component: BusyButton,
  args: { busy: false, busyLabel: s.saving, children: s.save, onClick: fn() },
} satisfies Meta<typeof BusyButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Idle: Story = {};

export const Busy: Story = {
  args: { busy: true },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole("button");
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute("aria-busy", "true");
  },
};

export const Disabled: Story = { args: { disabled: true } };

export const WithIcon: Story = {
  args: {
    busyLabel: s.running,
    children: (
      <>
        <Play aria-hidden />
        {s.run}
      </>
    ),
  },
};

export const ClickStartsWork: Story = {
  render: (args) => {
    const [busy, setBusy] = useState(false);
    return (
      <BusyButton
        {...args}
        busy={busy}
        onClick={(event) => {
          args.onClick?.(event);
          setBusy(true);
        }}
      />
    );
  },
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole("button", { name: s.save });
    await userEvent.click(button);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(button).toHaveAttribute("aria-busy", "true"));
    await expect(button).toBeDisabled();
  },
};
