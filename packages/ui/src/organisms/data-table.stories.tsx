import type { Meta, StoryObj } from "@storybook/react-vite";
import type { DataTableColumn } from "@ui/lib/table";
import { EmptyState } from "@ui/molecules/empty-state";
import { expect, fn, userEvent, within } from "storybook/test";
import { DataTable } from "./data-table";

interface Run {
  id: string;
  workflow: string;
  status: string;
  started: string;
  source: string;
}

const rows: Run[] = [
  {
    id: "r1",
    workflow: "Rechnungen nach Drive",
    status: "Erledigt",
    started: "08:12",
    source: "Zeitplan",
  },
  {
    id: "r2",
    workflow: "Offene Issues · durableflow",
    status: "Fehlgeschlagen",
    started: "07:00",
    source: "Chat",
  },
  {
    id: "r3",
    workflow: "Wettbewerber-Preise",
    status: "Erledigt",
    started: "Gestern",
    source: "Zeitplan",
  },
];

const columns: DataTableColumn<Run>[] = [
  { id: "workflow", header: "Workflow", cell: (row) => row.workflow, width: "w-[40%]" },
  { id: "status", header: "Status", cell: (row) => row.status, width: "w-[20%]" },
  { id: "started", header: "Gestartet", cell: (row) => row.started, cardLabel: true },
  { id: "source", header: "Quelle", cell: (row) => row.source, priority: "low" },
];

const open = fn();
const more = fn();

const meta = {
  title: "Organisms/DataTable",
  component: DataTable<Run>,
  args: {
    collectionId: "runs",
    columns,
    data: rows,
    getRowId: (row: Run) => row.id,
    onOpen: open,
    rowLabel: (row: Run) => `Open ${row.workflow}`,
    empty: <EmptyState inline title="No runs yet." />,
  },
} satisfies Meta<typeof DataTable<Run>>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Rows: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [link] = canvas.getAllByRole("button", { name: "Open Rechnungen nach Drive" });
    if (!link) throw new Error("row link missing");
    link.focus();
    await userEvent.keyboard("{Enter}");
    await expect(open).toHaveBeenCalledWith(rows[0]);
  },
};

export const Grouped: Story = {
  tags: ["visual"],
  args: { grouping: { getKey: (row: Run) => row.source } },
};

export const Loading: Story = { args: { pending: true } };

export const Empty: Story = {
  args: { data: [] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByText("No runs yet.")[0]).toBeVisible();
  },
};

export const Failed: Story = {
  args: { error: <EmptyState inline title="Runs could not be loaded." /> },
};

export const MoreToLoad: Story = {
  args: { infinite: { fetchNextPage: more, hasNextPage: true, isFetchingNextPage: false } },
  play: async ({ canvasElement }) => {
    const [button] = within(canvasElement).getAllByRole("button", { name: "Weitere laden" });
    if (!button) throw new Error("load more missing");
    await userEvent.click(button);
    await expect(more).toHaveBeenCalled();
  },
};

export const PickColumns: Story = {
  args: { pickColumns: true },
};
