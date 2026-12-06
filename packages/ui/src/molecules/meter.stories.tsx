import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { Meter, type MeterData, MeterList } from "./meter";

const QUOTA: MeterData = {
  label: "AI budget",
  value: 38,
  max: 50,
  format: { style: "currency", currency: "EUR" },
};
const METERS: MeterData[] = [
  QUOTA,
  { label: "Runs this month", value: 9200, max: 10000, unit: "runs" },
  { label: "Storage", value: 5.2, max: 5, unit: "GB" },
  { label: "Onboarding", value: 3, max: 5, kind: "progress" },
];

const meta = {
  title: "Molecules/Meter",
  component: Meter,
  args: { meter: QUOTA },
  tags: ["visual"],
} satisfies Meta<typeof Meter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const meter = within(canvasElement).getByRole("meter", { name: "AI budget" });
    await expect(meter).toHaveProperty("value", 38);
  },
};

export const NearLimit: Story = {
  args: { meter: { label: "Runs this month", value: 9200, max: 10000, unit: "runs" } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/Knapp/)).toBeVisible();
  },
};

export const OverLimit: Story = {
  args: { meter: { label: "Storage", value: 5.2, max: 5, unit: "GB" } },
};

const listAt = (width: number): Story => ({
  render: () => (
    <div style={{ width }}>
      <MeterList meters={METERS} label="Limits" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const list = canvasElement.querySelector<HTMLElement>("[data-slot=meter-list]");
    await expect(list?.scrollWidth).toBeLessThanOrEqual((list?.clientWidth ?? 0) + 1);
    await expect(within(canvasElement).getAllByRole("meter")).toHaveLength(METERS.length);
  },
});

export const ListPhone = listAt(358);
export const ListTablet = listAt(768);
export const ListDesktop = listAt(1440);
export const ListEnglishDark: Story = { ...listAt(420), globals: { locale: "en", theme: "dark" } };
