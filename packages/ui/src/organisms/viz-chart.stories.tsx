import type { Meta, StoryObj } from "@storybook/react-vite";
import type { VizChartSpec } from "@ui/lib/viz";
import { VIZ_BAR as BAR, VIZ_SAMPLES as SPECS } from "@ui/test/viz-samples";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { VizChart } from "./viz-chart";

const meta = {
  title: "Organisms/VizChart",
  component: VizChart,
  args: { spec: BAR },
  tags: ["visual"],
} satisfies Meta<typeof VizChart>;

export default meta;
type Story = StoryObj<typeof meta>;

const fits: Story["play"] = async ({ canvasElement }) => {
  const figure = canvasElement.querySelector<HTMLElement>("[data-slot=viz-chart]");
  if (!figure) throw new Error("chart missing");
  await waitFor(() => expect(figure.querySelector("[data-slot=viz-plot]")).not.toBeNull());
  await expect(figure.scrollWidth).toBeLessThanOrEqual(figure.clientWidth + 1);
  const box = figure.getBoundingClientRect();
  for (const child of figure.querySelectorAll<HTMLElement>("svg, [data-slot=heat-cell], li")) {
    await expect(child.getBoundingClientRect().right).toBeLessThanOrEqual(box.right + 1);
  }
};

const at = (spec: VizChartSpec, width: number): Story => ({
  args: { spec },
  render: (args) => (
    <div style={{ width }}>
      <VizChart {...args} />
    </div>
  ),
  play: fits,
});

export const Bar = at(SPECS.bar, 560);
export const Stacked = at(SPECS.stacked, 560);
export const Horizontal = at(SPECS.horizontal, 560);
export const Line = at(SPECS.line, 560);
export const Area = at(SPECS.area, 560);
export const Combo = at(SPECS.combo, 560);
export const Pie = at(SPECS.pie, 420);
export const DonutFoldsOther = at(SPECS.donut, 420);
export const Scatter = at(SPECS.scatter, 560);
export const Histogram = at(SPECS.histogram, 560);
export const Calendar = at(SPECS.calendar, 560);
export const Heatmap = at(SPECS.heatmap, 560);
export const Funnel = at(SPECS.funnel, 560);

export const LinePhone = at(SPECS.line, 390);
export const HeatmapPhone = at(SPECS.heatmap, 358);
export const CalendarTablet = at(SPECS.calendar, 768);
export const BarDesktop = at(SPECS.bar, 1440);
export const ComboEnglishDark: Story = {
  ...at(SPECS.combo, 768),
  globals: { locale: "en", theme: "dark" },
};
export const HeatmapEnglishDark: Story = {
  ...at(SPECS.heatmap, 768),
  globals: { locale: "en", theme: "dark" },
};

export const Empty: Story = {
  args: { spec: { ...BAR, series: [] } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("Keine Daten")).toBeVisible();
  },
};

export const Loading: Story = {
  args: { spec: null },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("[aria-busy=true]")).not.toBeNull();
  },
};

export const TableToggle: Story = {
  args: { spec: SPECS.bar },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole("button", { name: "Tabelle" });
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByRole("table")).toBeVisible();
    await expect(canvas.getByRole("columnheader", { name: "Failed" })).toBeVisible();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.queryByRole("table")).toBeNull();
  },
};

export const DescribedForScreenReaders: Story = {
  args: { spec: SPECS.bar },
  play: async ({ canvasElement }) => {
    const figure = canvasElement.querySelector("figure");
    const id = figure?.getAttribute("aria-describedby") ?? "";
    const text = canvasElement.ownerDocument.getElementById(id)?.textContent ?? "";
    await expect(text).toContain("Balkendiagramm");
    await expect(text).toContain("12 Werte");
  },
};
