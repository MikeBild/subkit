import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { StoryHarness, type StorySeed } from "@/app/story-harness";
import { translate } from "@/lib/i18n";
import { workflowCollectionKeys } from "../api/workflow-collection";
import type { WorkflowListItem } from "../model/workflow-collection";
import { WorkflowDetail } from "./workflow-detail";

const NOW = "2026-12-05T08:00:00.000Z";

function workflow(patch: Partial<WorkflowListItem> = {}): WorkflowListItem {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    operating_status: "active",
    connector_references: [
      { step_id: "read", connector_id: "c1", slug: "github", name: "GitHub", reason: "available" },
    ],
    creator: null,
    checksum: null,
    tenant_id: "t",
    slug: "issues",
    category: "development",
    category_source: "human",
    name: "Open issues",
    description: null,
    description_source: "human",
    lifecycle: "active",
    current_version_id: null,
    draft_version_id: null,
    current_version: 1,
    created_at: "2026-11-01T08:00:00.000Z",
    updated_at: NOW,
    last_executed_at: NOW,
    health_state: "healthy",
    health_reason: null,
    health_changed_at: null,
    invalid: false,
    steps: [
      { id: "read", kind: "request", connector_id: "c1", http: { method: "GET", path: "/issues" } },
    ],
    input_schema: null,
    output_schema: null,
    output_transform: null,
    output_transform_function: null,
    response_filters: null,
    validation_expression: null,
    validation_function: null,
    timeout_ms: null,
    max_llm_tokens_per_run: null,
    trigger: { kind: "request" },
    schedule: null,
    pending_schedule: null,
    webhooks_active: 0,
    effective_trigger: { kind: "webhook", source: "binding", state: "active" },
    connectors: ["github"],
    authority_environments: { dev: null, prod: null },
    ...patch,
  };
}

const item = workflow();

const run = (id: string, status: "completed" | "failed", minutes: number) => ({
  id,
  workflow_id: item.id,
  status,
  created_at: NOW,
  started_at: new Date(Date.parse(NOW) - minutes * 60_000).toISOString(),
  completed_at: new Date(Date.parse(NOW) - minutes * 60_000 + 1_400).toISOString(),
  failure: null,
});

const seed: StorySeed = [
  [
    ["workflow", item.id, "detail-runs"],
    { items: [run("r1", "completed", 5), run("r2", "failed", 60)], total: 2 },
  ],
  [
    ["workflow", item.id, "versions", "chain"],
    {
      items: [
        { id: "v2", version: 2, note: "Filter added" },
        { id: "v1", version: 1, note: "Created in chat" },
      ],
    },
  ],
  [workflowCollectionKeys.stats(item.id), { groups: [] }],
  [["run", "r1", "steps"], { items: [] }],
  [["run", "r2", "steps"], { items: [] }],
  [["run", "r1", "detail"], { result_markdown: "**3 offene Issues**" }],
];

const meta = {
  title: "Features/Workflows/WorkflowDetail",
  component: WorkflowDetail,
  args: { workflow: item, canWrite: true, canRun: true, canReadStats: true },
  render: (args, context) => (
    <StoryHarness locale={context.globals.locale === "en" ? "en" : "de"} seed={seed}>
      {() => <WorkflowDetail {...args} />}
    </StoryHarness>
  ),
} satisfies Meta<typeof WorkflowDetail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: item.name })).toBeVisible();
    await expect(canvas.getByRole("button", { name: translate("de", "wfc.change") })).toBeVisible();
    await expect(canvas.getByText("v2")).toBeVisible();
  },
};

export const ReadOnly: Story = {
  tags: ["visual"],
  args: { canWrite: false, canRun: false, canChat: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: item.name })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: translate("de", "wfc.form") })).toBeNull();
    await expect(canvas.queryByRole("button", { name: translate("de", "wfc.change") })).toBeNull();
    await expect(
      canvas.getByRole("button", { name: translate("de", "wfc.allSteps") }),
    ).toBeVisible();
  },
};

export const Confirmed: Story = {
  tags: ["visual"],
  args: {
    workflow: {
      ...item,
      current_version_id: "v2",
      authority_environments: {
        dev: null,
        prod: {
          state: "approved",
          ready_for_new_run: true,
          authority_id: null,
          valid_from: null,
          workflow_version_id: "v2",
          version: 2,
          valid_until: null,
          max_runs: null,
          remaining_runs: null,
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: item.name })).toBeVisible();
    await expect(
      canvas.getByText(
        `${translate("de", "wfc.authority.untilRevoked")} · ${translate("de", "wfc.version", { n: 2 })}`,
      ),
    ).toBeVisible();
  },
};
