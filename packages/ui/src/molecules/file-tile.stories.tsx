import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { FileText } from "lucide-react";
import { expect, within } from "storybook/test";
import { FileTile } from "./file-tile";

const meta = {
  title: "Molecules/FileTile",
  component: FileTile,
  tags: ["visual"],
  args: {
    name: "quarterly-report-2026-q4-final-version.xlsx",
    meta: "application/vnd.ms-excel · 4,5 MB",
    href: "https://example.com/report.xlsx",
    downloadLabel: de.catalog.result.download,
  },
} satisfies Meta<typeof FileTile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Downloadable: Story = {
  play: async ({ canvasElement }) => {
    const link = within(canvasElement).getByRole("link", { name: /quarterly-report/ });
    await expect(link).toHaveAttribute("download", "quarterly-report-2026-q4-final-version.xlsx");
  },
};

export const WithoutLink: Story = {
  args: { href: undefined, icon: FileText, meta: undefined, name: "notes.txt" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("link")).toBeNull();
  },
};

export const Narrow: Story = {
  render: (args) => (
    <div style={{ width: 280 }}>
      <FileTile {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const tile = canvasElement.querySelector<HTMLElement>("[data-slot=file-tile]");
    await expect(tile?.scrollWidth).toBeLessThanOrEqual(tile?.clientWidth ?? 0);
  },
};
