import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { DashboardGrid } from "./dashboard-grid";
import { MeterList } from "./meter";
import { StatRow } from "./stat-tile";

const TILES = [
  {
    id: "stats",
    span: "full" as const,
    content: (
      <StatRow
        stats={[
          { label: "Runs", value: 1284, previous: 1100 },
          { label: "Failed", value: 6, previous: 9, good: "down" },
          { label: "Cost", value: 42.5, format: { style: "currency", currency: "EUR" } },
        ]}
      />
    ),
  },
  {
    id: "limits",
    content: (
      <MeterList
        meters={[
          { label: "AI budget", value: 38, max: 50 },
          { label: "Storage", value: 2.1, max: 5, unit: "GB" },
        ]}
      />
    ),
  },
  { id: "note", content: <p className="text-sm">Two connectors need a new sign-in.</p> },
  { id: "wide", span: 2 as const, content: <p className="text-sm">Weekly summary</p> },
];

const meta = {
  title: "Molecules/DashboardGrid",
  component: DashboardGrid,
  args: { tiles: TILES, title: "Week 49" },
  tags: ["visual"],
} satisfies Meta<typeof DashboardGrid>;

export default meta;
type Story = StoryObj<typeof meta>;

const at = (width: number, columns: number): Story => ({
  render: (args) => (
    <div style={{ width }}>
      <DashboardGrid {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const grid = canvasElement.querySelector<HTMLElement>("[data-slot=dashboard-grid]");
    if (!grid) throw new Error("grid missing");
    await expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth + 1);
    const inner = grid.querySelector<HTMLElement>("[data-slot=dashboard-tile]")?.parentElement;
    if (!inner) throw new Error("tiles missing");
    await expect(getComputedStyle(inner).gridTemplateColumns.split(" ").length).toBe(columns);
  },
});

export const Phone = at(358, 1);
export const Tablet = at(768, 2);
export const Desktop = at(1440, 3);
export const EnglishDark: Story = { ...at(768, 2), globals: { locale: "en", theme: "dark" } };
