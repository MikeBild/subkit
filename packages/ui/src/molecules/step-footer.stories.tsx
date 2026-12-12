import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import { FooterSlot, StepFooter } from "./step-footer";

const s = moleculesBSamples.de.footer;

const meta = {
  title: "Molecules/StepFooter",
  component: StepFooter,
  args: { backLabel: s.back, nextLabel: s.next, next: fn(), back: fn() },
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof StepFooter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const BackAndNext: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: s.next }));
    await userEvent.click(canvas.getByRole("button", { name: s.back }));
    await expect(args.next).toHaveBeenCalledTimes(1);
    await expect(args.back).toHaveBeenCalledTimes(1);
  },
};

export const FirstStep: Story = {
  render: ({ back: _back, ...args }) => <StepFooter {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("button", { name: s.back })).toBeNull();
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: s.next })).toHaveFocus();
  },
};

export const WithSkip: Story = {
  args: { skip: fn(), skipLabel: s.skip },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: s.skip }));
    await expect(args.skip).toHaveBeenCalledTimes(1);
    await expect(args.next).not.toHaveBeenCalled();
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: s.next })).toBeDisabled();
  },
};

export const CustomLabel: Story = { tags: ["visual"], args: { label: s.finish } };

export const BackOnly: Story = {
  args: { backOnly: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("button", { name: s.next })).toBeNull();
  },
};

export const InFooterSlot: Story = {
  render: function Render(args) {
    const [slot, setSlot] = useState<HTMLDivElement | null>(null);
    return (
      <FooterSlot.Provider value={slot}>
        <div className="h-24 rounded-lg border p-4">
          <StepFooter {...args} />
        </div>
        <div ref={setSlot} data-testid="footer-slot" className="mt-2 border-t pt-2" />
      </FooterSlot.Provider>
    );
  },
  play: async ({ canvasElement }) => {
    const slot = await within(canvasElement).findByTestId("footer-slot");
    await expect(within(slot).getByRole("button", { name: s.next })).toBeInTheDocument();
  },
};
