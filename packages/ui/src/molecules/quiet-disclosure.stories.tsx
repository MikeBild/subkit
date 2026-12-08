import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { atomsSamples } from "../i18n/samples/atoms";
import { QuietDisclosure } from "./quiet-disclosure";

const s = atomsSamples.de.collapsible;

const meta = {
  title: "Molecules/QuietDisclosure",
  component: QuietDisclosure,
  args: { label: s.trigger, defaultOpen: false, children: s.content },
  render: (args) => (
    <div className="w-80 text-sm">
      <p className="mb-2">{s.content}</p>
      <QuietDisclosure {...args} testId="quiet">
        <p className="rounded-md bg-muted p-3 text-xs">{s.content}</p>
      </QuietDisclosure>
    </div>
  ),
} satisfies Meta<typeof QuietDisclosure>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = { args: { defaultOpen: true } };

export const StaysQuiet: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole("button", { name: s.trigger });
    await expect(canvasElement.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull();
    await expect(trigger.className).toContain("sk-quiet-disclosure");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
  },
};
