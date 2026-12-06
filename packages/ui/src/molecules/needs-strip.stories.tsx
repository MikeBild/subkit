import type { Meta, StoryObj } from "@storybook/react-vite";
import { deSamples as S } from "@ui/i18n/samples";
import { expect, fn, userEvent, within } from "storybook/test";
import { NeedsStrip } from "./needs-strip";

const open = fn();

const meta = {
  title: "Molecules/NeedsStrip",
  component: NeedsStrip,
  args: {
    label: "2 brauchen dich",
    items: [
      { id: "a", title: S.paypal, reason: S.csvChanged, onOpen: open },
      { id: "b", title: S.searchConsole, reason: S.noPermission, onOpen: open },
    ],
  },
} satisfies Meta<typeof NeedsStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("region", { name: "2 brauchen dich" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: /PayPal/ }));
    await expect(open).toHaveBeenCalled();
  },
};

export const Empty: Story = {
  args: { items: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[data-slot="needs-strip"]')).toBeNull();
  },
};
