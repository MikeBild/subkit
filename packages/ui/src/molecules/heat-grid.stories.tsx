import type { Meta, StoryObj } from "@storybook/react-vite";
import { VIZ_SAMPLES } from "@ui/test/viz-samples";
import { expect, within } from "storybook/test";
import { HeatGrid } from "./heat-grid";

const meta = {
  title: "Molecules/HeatGrid",
  component: HeatGrid,
  args: { spec: VIZ_SAMPLES.heatmap, label: "Runs by weekday and hour" },
  tags: ["visual"],
} satisfies Meta<typeof HeatGrid>;

export default meta;
type Story = StoryObj<typeof meta>;

const at = (width: number, calendar = false): Story => ({
  ...(calendar ? { args: { spec: VIZ_SAMPLES.calendar, label: "Runs per day" } } : {}),
  render: (args) => (
    <div style={{ width }}>
      <HeatGrid {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const grid = canvasElement.querySelector<HTMLElement>("[data-slot=heat-grid]");
    if (!grid) throw new Error("grid missing");
    await expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth + 1);
    await expect(within(canvasElement).getByRole("img")).toBeVisible();
  },
});

export const Matrix = at(560);
export const MatrixPhone = at(358);
export const CalendarTablet = at(768, true);
export const CalendarDesktop = at(1440, true);
export const CalendarPhoneEnglishDark: Story = {
  ...at(358, true),
  globals: { locale: "en", theme: "dark" },
};
