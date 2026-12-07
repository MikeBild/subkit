import type { Meta, StoryObj } from "@storybook/react-vite";
import { VIZ_SAMPLES } from "@ui/test/viz-samples";
import { expect, within } from "storybook/test";
import { FunnelBars } from "./funnel-bars";

const meta = {
  title: "Molecules/FunnelBars",
  component: FunnelBars,
  args: { spec: VIZ_SAMPLES.funnel },
  tags: ["visual"],
} satisfies Meta<typeof FunnelBars>;

export default meta;
type Story = StoryObj<typeof meta>;

const at = (width: number): Story => ({
  render: (args) => (
    <div style={{ width }}>
      <FunnelBars {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const funnel = canvasElement.querySelector<HTMLElement>("[data-slot=funnel]");
    await expect(funnel?.scrollWidth).toBeLessThanOrEqual((funnel?.clientWidth ?? 0) + 1);
    await expect(within(canvasElement).getAllByRole("listitem")).toHaveLength(5);
  },
});

export const Default = at(560);
export const Phone = at(358);
export const Desktop = at(1440);
export const EnglishDark: Story = { ...at(768), globals: { locale: "en", theme: "dark" } };
