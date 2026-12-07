import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { StatRow, StatTile, type StatTileData } from "./stat-tile";

const RUNS: StatTileData = {
  label: "Runs this week",
  value: 1284,
  previous: 1100,
  trend: [820, 900, 870, 940, 1010, 980, 1100, 1060, 1150, 1210, 1190, 1284],
};
const COST: StatTileData = {
  label: "AI cost",
  value: 42.5,
  previous: 38.1,
  good: "down",
  format: { style: "currency", currency: "EUR" },
  target: 50,
};
const FAILURES: StatTileData = { label: "Failed runs", value: 6, previous: 9, good: "down" };
const DURATION: StatTileData = {
  label: "Median duration",
  value: 1830,
  previous: 1830,
  format: { style: "duration" },
};
const ROW = [RUNS, COST, FAILURES, DURATION];

const meta = {
  title: "Molecules/StatTile",
  component: StatTile,
  args: { stat: RUNS },
  tags: ["visual"],
} satisfies Meta<typeof StatTile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("1.284")).toBeVisible();
    await expect(within(canvasElement).getByText("gestiegen")).toBeInTheDocument();
  },
};

export const GoodWhenDown: Story = {
  args: { stat: COST },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/Ziel/)).toBeVisible();
  },
};

export const NoValue: Story = { args: { stat: { label: "Runs this week", value: null } } };

const LONG_LABEL = "Maximum chance of precipitation over the whole day";

export const LongLabel: Story = {
  args: { stat: { label: LONG_LABEL, value: 100, unit: "%" } },
  decorators: [
    (Story) => (
      <div style={{ width: 176 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const label = within(canvasElement).getByText(LONG_LABEL);
    await expect(label).toHaveAttribute("title", LONG_LABEL);
    await expect(label).toHaveClass("line-clamp-2");
  },
};

const fits: Story["play"] = async ({ canvasElement }) => {
  const row = canvasElement.querySelector<HTMLElement>("[data-slot=stat-row]");
  if (!row) throw new Error("row missing");
  await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
  for (const tile of row.querySelectorAll<HTMLElement>("[data-slot=stat-tile]"))
    await expect(tile.scrollWidth).toBeLessThanOrEqual(tile.clientWidth + 1);
};

const rowAt = (width: number): Story => ({
  render: () => (
    <div style={{ width }}>
      <StatRow stats={ROW} label="Week" />
    </div>
  ),
  play: fits,
});

export const RowPhone = rowAt(358);
export const RowTablet = rowAt(768);
export const RowDesktop = rowAt(1440);
export const RowEnglishDark: Story = { ...rowAt(768), globals: { locale: "en", theme: "dark" } };
