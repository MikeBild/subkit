import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { moleculesBSamples } from "../i18n/samples/molecules-b";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "./table";

const s = moleculesBSamples.de.table;
type Row = (typeof s.rows)[number];

function RunsTable({ rows, footer = false }: { rows: readonly Row[]; footer?: boolean }) {
  return (
    <Table>
      <TableCaption>{s.caption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead className="w-1/2">{s.columns.workflow}</TableHead>
          <TableHead>{s.columns.status}</TableHead>
          <TableHead>{s.columns.started}</TableHead>
          <TableHead className="text-right">{s.columns.duration}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={4} className="text-center text-muted-foreground">
              {s.empty}
            </TableCell>
          </TableRow>
        ) : (
          rows.map((row, index) => (
            <TableRow key={`${row.id}-${index}`} data-state={index === 0 ? "selected" : undefined}>
              <TableCell className="font-medium">{row.workflow}</TableCell>
              <TableCell>{row.status}</TableCell>
              <TableCell className="tabular-nums">{row.started}</TableCell>
              <TableCell className="text-right tabular-nums">{row.duration}</TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
      {footer ? (
        <TableFooter>
          <TableRow>
            <TableCell colSpan={3}>{s.total}</TableCell>
            <TableCell className="text-right">{s.totalValue}</TableCell>
          </TableRow>
        </TableFooter>
      ) : null}
    </Table>
  );
}

const meta = {
  title: "Molecules/Table",
  component: RunsTable,
  args: { rows: s.rows },
  decorators: [
    (Story) => (
      <div className="max-w-3xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof RunsTable>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Runs: Story = {
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole("table", { name: s.caption });
    await expect(within(table).getAllByRole("row")).toHaveLength(s.rows.length + 1);
    await expect(within(table).getAllByRole("columnheader")).toHaveLength(4);
  },
};

export const WithFooter: Story = { tags: ["visual"], args: { footer: true } };

export const Empty: Story = {
  args: { rows: [] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("cell", { name: s.empty })).toBeVisible();
  },
};

export const LongText: Story = {
  tags: ["visual"],
  args: {
    rows: s.rows.map((row, index) => (index === 1 ? { ...row, workflow: s.longWorkflow } : row)),
  },
};

export const ManyRows: Story = {
  tags: ["visual"],
  args: { rows: Array.from({ length: 5 }, () => s.rows).flat() },
};
