import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { DataGrid } from "./data-grid";

const r = de.catalog.result;
const customers = ["Acme GmbH", "Globex", "Initech", "Umbrella"];
const rows = Array.from({ length: 5000 }, (_, index) => ({
  id: `INV-${10000 + index}`,
  customer: customers[index % 4] ?? "Acme GmbH",
  amount: Math.round(((index * 37) % 1000) * 1.5 * 100) / 100,
  paid: index % 3 !== 0,
}));
const columns = [
  { key: "id", label: "Invoice" },
  { key: "customer", label: "Customer" },
  { key: "amount", label: "Amount", align: "right" as const },
  { key: "paid", label: "Paid" },
];

const meta = {
  title: "Organisms/DataGrid",
  component: DataGrid,
  tags: ["visual"],
  args: { label: "Invoices", columns, rows: rows.slice(0, 4) },
} satisfies Meta<typeof DataGrid>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Small: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("searchbox")).toBeNull();
    await expect(canvas.getByText("INV-10003")).toBeVisible();
  },
};

export const SortByKeyboard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const sort = canvas.getByRole("button", { name: r.sortBy("Amount") });
    sort.focus();
    await userEvent.keyboard("{Enter}");
    await expect(sort.closest("th")).toHaveAttribute("aria-sort", "ascending");
    const first = canvasElement.querySelector("tbody tr[aria-rowindex='2'] td:nth-child(3)");
    await expect(first).toHaveTextContent("0");
  },
};

export const LargeVirtualized: Story = {
  args: { rows },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const region = canvas.getByRole("region", { name: "Invoices" });
    await expect(region.querySelectorAll("tbody tr[aria-rowindex]").length).toBeLessThan(60);
    region.scrollTop = 36 * 2500;
    region.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(canvas.getByText("INV-12500")).toBeVisible());
  },
};

export const Filtered: Story = {
  args: { rows: rows.slice(0, 40) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox", { name: r.filter }), "globex");
    await waitFor(() => expect(canvas.getByText(r.rows(10, 40))).toBeVisible());
    await userEvent.clear(canvas.getByRole("searchbox", { name: r.filter }));
    await userEvent.type(canvas.getByRole("searchbox", { name: r.filter }), "nothing-matches");
    await expect(await canvas.findByText(r.noMatch)).toBeVisible();
  },
};

export const Empty: Story = {
  args: { rows: [] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(de.catalog.empty)).toBeVisible();
  },
};

export const NarrowCard: Story = {
  args: { rows: rows.slice(0, 12) },
  render: (args) => (
    <div style={{ width: 320 }}>
      <DataGrid {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const grid = canvasElement.querySelector<HTMLElement>("[data-slot=data-grid]");
    if (!grid) throw new Error("grid missing");
    await expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth);
  },
};
