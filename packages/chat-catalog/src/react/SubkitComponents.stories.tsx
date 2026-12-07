import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { expect, fn, userEvent, within } from "storybook/test";
import { SAMPLE_STEPS } from "../cards/samples.ts";
import { SUBKIT_CATALOG_ID } from "../catalog/subkit.ts";
import { type JsonObject, type JsonValue, toJson } from "../protocol/json-pointer.ts";
import type { AgentMessage } from "../protocol/schema.ts";
import { SurfacePlayer } from "./SurfacePlayer.tsx";

const labels = de.catalog;
const SURFACE = "component-demo";

function surface(
  component: { component: string; [key: string]: unknown },
  data: JsonObject,
): AgentMessage[] {
  return [
    {
      version: "1.0",
      createSurface: {
        surfaceId: SURFACE,
        catalogId: SUBKIT_CATALOG_ID,
        components: [{ ...component, id: "root" }],
      },
    },
    ...Object.entries(data).map(
      ([key, value]): AgentMessage => ({
        version: "1.0",
        updateDataModel: { surfaceId: SURFACE, path: `/${key}`, value },
      }),
    ),
  ];
}

const days: JsonValue = Array.from({ length: 14 }, (_, index) => ({
  date: `2026-11-${String(index + 16).padStart(2, "0")}`,
  ok: 3 + (index % 4),
  failed: index % 5 === 0 ? 1 : 0,
}));

const meta = {
  title: "Catalog/SubKit components",
  component: SurfacePlayer,
  tags: ["visual"],
  args: { messages: [], surfaceId: SURFACE, onAction: fn() },
} satisfies Meta<typeof SurfacePlayer>;

export default meta;
type Story = StoryObj<typeof meta>;

const rendersWithoutFallback: Story["play"] = async ({ canvasElement }) => {
  await expect(within(canvasElement).queryByText(labels.validation.invalid)).toBeNull();
  await expect(within(canvasElement).queryByText(labels.loading)).toBeNull();
};

export const FlowDiagram: Story = {
  args: {
    messages: surface(
      { component: "FlowDiagram", steps: { "@path": "/steps" }, label: "Invoice export" },
      {
        steps: toJson(
          SAMPLE_STEPS.map((step, index) => ({
            ...step,
            status: index < 2 ? "ok" : "pending",
          })),
        ),
      },
    ),
  },
  play: rendersWithoutFallback,
};

export const FlowDiagramWaitingForData: Story = {
  args: {
    messages: surface(
      { component: "FlowDiagram", steps: { "@path": "/steps" }, label: "Invoice export" },
      {},
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("[aria-busy='true']")).not.toBeNull();
  },
};

export const RunHistory: Story = {
  args: {
    messages: surface(
      { component: "RunHistory", days: { "@path": "/days" }, label: "Last 14 days" },
      { days },
    ),
  },
  play: rendersWithoutFallback,
};

export const DataTable: Story = {
  args: {
    messages: surface(
      { component: "DataTable", table: { "@path": "/table" } },
      {
        table: {
          caption: "Dry run, first 3 rows",
          columns: [
            { key: "invoice", label: "Invoice" },
            { key: "amount", label: "Amount", align: "right" },
          ],
          rows: [
            { invoice: "INV-1001", amount: 120 },
            { invoice: "INV-1002", amount: 89.5 },
            { invoice: "INV-1003", amount: 240 },
          ],
        },
      },
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("table")).toBeVisible();
    await expect(within(canvasElement).getByText("INV-1002")).toBeVisible();
  },
};

export const Chart: Story = {
  args: {
    messages: surface(
      { component: "Chart", chart: { "@path": "/chart" } },
      {
        chart: {
          type: "bar",
          title: "Runs per week",
          categories: ["W45", "W46", "W47"],
          series: [
            {
              name: "ok",
              data: [
                { label: "W45", value: 21 },
                { label: "W46", value: 25 },
                { label: "W47", value: 18 },
              ],
            },
          ],
        },
      },
    ),
  },
  play: rendersWithoutFallback,
};

export const EffectChips: Story = {
  args: {
    messages: surface(
      { component: "EffectChips", effects: { "@path": "/effects" } },
      {
        effects: [
          { kind: "read", label: "Gmail", target: "label:invoices" },
          { kind: "write", label: "Google Sheets", target: "Finance 2026" },
          { kind: "send", label: "Slack", target: "#finance" },
        ],
      },
    ),
  },
  play: rendersWithoutFallback,
};

export const DiffChips: Story = {
  args: {
    messages: surface(
      { component: "DiffChips", changes: { "@path": "/changes" } },
      {
        changes: [
          { change: "added", label: "Slack notice" },
          { change: "changed", label: "Schedule", before: "daily", after: "weekdays" },
          { change: "removed", label: "CSV export" },
        ],
      },
    ),
  },
  play: rendersWithoutFallback,
};

export const AuditTimeline: Story = {
  args: {
    messages: surface(
      { component: "AuditTimeline", entries: { "@path": "/entries" } },
      {
        entries: [
          {
            id: "a1",
            at: "2026-12-05T08:12:00Z",
            actor: "Ada",
            action: "approved",
            summary: "Invoice export v2",
            tone: "success",
          },
          {
            id: "a2",
            at: "2026-12-04T16:40:00Z",
            actor: "SubKit",
            action: "drafted",
            summary: "Invoice export v2",
          },
        ],
      },
    ),
  },
  play: rendersWithoutFallback,
};

export const SecretOnce: Story = {
  args: {
    messages: surface(
      {
        component: "SecretOnce",
        label: "Webhook secret",
        value: { "@path": "/secret" },
        acknowledge: { event: { name: "ack", context: { cardId: SURFACE } } },
      },
      { secret: "whsec_demo_4f9a21" },
    ),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText("whsec_demo_4f9a21")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: labels.secret.reveal }));
    await expect(canvas.getByText("whsec_demo_4f9a21")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: labels.actions.ack }));
    await expect(args.onAction).toHaveBeenCalledTimes(1);
  },
};

export const ApprovalBar: Story = {
  args: {
    messages: surface(
      {
        component: "ApprovalBar",
        save: { event: { name: "save" } },
        saveAndEnable: { event: { name: "save_enable" } },
        rephrase: { event: { name: "rephrase" } },
        busy: { "@path": "/busy" },
      },
      { busy: false },
    ),
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: labels.actions.save_enable }),
    );
    await expect(args.onAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: expect.objectContaining({ name: "save_enable" }) }),
      undefined,
    );
  },
};

export const ApprovalBarBusy: Story = {
  args: {
    messages: surface(
      {
        component: "ApprovalBar",
        save: { event: { name: "save" } },
        rephrase: { event: { name: "rephrase" } },
        busy: { "@path": "/busy" },
      },
      { busy: true },
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("button", { name: labels.actions.save }),
    ).toBeDisabled();
  },
};

export const McpApp: Story = {
  args: {
    messages: surface({ component: "McpApp", url: "about:blank", title: "Demo app" }, {}),
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("iframe")).toBeNull();
  },
};
