import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { storyText, withI18n } from "@/lib/story-i18n";
import type { FinalRunReceipt } from "../model/final-run";
import { FinalRunCardView } from "./final-run-card";

const grant = {
  environment: "prod" as const,
  valid_from: "2026-12-07T10:00:00.000Z",
  valid_until: null,
  max_runs: null,
};

const receipt = (overrides: Partial<FinalRunReceipt> = {}): FinalRunReceipt => ({
  receipt_id: "00000000-0000-4000-8000-000000000001",
  status: "pending",
  snapshot_digest: "a".repeat(64),
  expires_at: "2099-01-01T00:00:00.000Z",
  workflow_name: "Berlin weather",
  workflow_slug: "berlin-weather",
  reviewed_version_number: null,
  environment: null,
  description: "Tomorrow's weather in Berlin",
  checks: [],
  effects: [
    {
      step_id: "forecast",
      connector_name: "Open-Meteo",
      connector_slug: "open-meteo",
      effect: "read",
      target: "https://api.open-meteo.com/v1/forecast",
    },
  ],
  affected_triggers: [],
  actions: { activate: false, grant: null, schedule: null },
  suggested_actions: {
    activate: false,
    grant,
    schedule: { cron: "0 7 * * *", timezone: "Europe/Berlin" },
  },
  run_input_available: true,
  environment_blocks: [],
  public_connectors_to_promote: [],
  approval: { required: true, reason: "none" },
  result: null,
  ...overrides,
});

const meta = {
  title: "Features/Workflows/FinalRunCard",
  component: FinalRunCardView,
  decorators: [
    withI18n,
    (Story) => (
      <div className="w-full max-w-[36rem] p-4">
        <Story />
      </div>
    ),
  ],
  args: {
    receipt: receipt(),
    state: "ready",
    choice: null,
    title: "Berlin weather",
    onAct: fn(),
    onDecline: fn(),
    onRetry: fn(),
    testId: "final-run",
  },
} satisfies Meta<typeof FinalRunCardView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  tags: ["visual"],
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(storyText(globals, "finalRun.runNow"))).toBeVisible();
    await userEvent.click(canvas.getByTestId("final-run-run-now"));
    await expect(args.onAct).toHaveBeenCalledWith("run");
  },
};

export const DefaultEnglish: Story = {
  ...Default,
  globals: { locale: "en" },
};

export const ProdBlocked: Story = {
  tags: ["visual"],
  args: {
    receipt: receipt({
      suggested_actions: {
        activate: false,
        grant: { ...grant, environment: "dev" },
        schedule: null,
      },
      environment_blocks: [
        {
          environment: "prod",
          code: "connector_missing",
          step_id: "forecast",
          connector_name: "Open-Meteo",
        },
      ],
    }),
  },
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("final-run-prod-blocked")).toBeVisible();
    await expect(canvas.getByText(storyText(globals, "finalRun.prodBlocked"))).toBeVisible();
    await expect(canvas.queryByTestId("final-run-turn-on")).toBeNull();
    await userEvent.click(canvas.getByTestId("final-run-run-now"));
    await expect(args.onAct).toHaveBeenCalledWith("run");
  },
};

export const ProdBlockedEnglish: Story = {
  ...ProdBlocked,
  globals: { locale: "en" },
};

export const Running: Story = {
  tags: ["visual"],
  args: { state: "acting", choice: "run" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("final-run-run-now")).toBeDisabled();
  },
};

export const RunningEnglish: Story = { ...Running, globals: { locale: "en" } };

export const Changed: Story = {
  tags: ["visual"],
  args: { state: "changed" },
  render: (args, { globals }) => (
    <FinalRunCardView {...args} message={storyText(globals, "finalRun.changed")} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("final-run-run-now")).toBeEnabled();
  },
};

export const ChangedEnglish: Story = { ...Changed, globals: { locale: "en" } };

export const ErrorWithRetry: Story = {
  tags: ["visual"],
  args: { state: "error" },
  render: (args, { globals }) => (
    <FinalRunCardView
      {...args}
      message={`${storyText(globals, "finalRun.failed")} ${storyText(globals, "finalRun.failure.unknown")}`}
    />
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toBeVisible();
    await userEvent.click(canvas.getByTestId("final-run-retry"));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};

export const ErrorWithRetryEnglish: Story = { ...ErrorWithRetry, globals: { locale: "en" } };

export const Confirmed: Story = {
  tags: ["visual"],
  args: {
    state: "done",
    receipt: receipt({
      status: "completed",
      actions: { activate: true, grant, schedule: null },
      result: {
        workflow_id: "00000000-0000-4000-8000-000000000002",
        authority_id: "00000000-0000-4000-8000-000000000003",
        schedule_id: null,
        saved: true,
        activated: true,
        granted: true,
        pair_request_id: null,
        approval_source: "click",
        run: {
          state: "queued",
          execution_id: "00000000-0000-4000-8000-000000000004",
          reason: null,
        },
      },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("final-run-run")).toBeVisible();
    await expect(canvas.queryByTestId("final-run-run-now")).toBeNull();
  },
};

export const ConfirmedEnglish: Story = { ...Confirmed, globals: { locale: "en" } };

const turnedOn = receipt({
  status: "completed",
  run_input_available: false,
  actions: { activate: true, grant, schedule: null },
  result: {
    workflow_id: "00000000-0000-4000-8000-000000000002",
    authority_id: "00000000-0000-4000-8000-000000000003",
    schedule_id: null,
    saved: true,
    activated: true,
    granted: true,
    pair_request_id: null,
    approval_source: "click",
    run: null,
  },
});

/** #1699: a finished card shows only its outcome; no decision can be sent a second time. */
export const DoneTurnedOn: Story = {
  tags: ["visual"],
  args: { state: "done", receipt: turnedOn },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    const environment = storyText(globals, "run.environment.prod");
    await expect(
      canvas.getByText(storyText(globals, "finalRun.done", { environment })),
    ).toBeVisible();
    await expect(canvas.queryAllByRole("button")).toHaveLength(0);
    for (const id of ["approve", "decline", "pending", "run-now", "save-only"])
      await expect(canvas.queryByTestId(`final-run-${id}`)).toBeNull();
  },
};

export const DoneTurnedOnEnglish: Story = { ...DoneTurnedOn, globals: { locale: "en" } };

export const YellowPreflight: Story = {
  globals: { locale: "en" },
  args: {
    notes: {
      modelUnchecked: false,
      judgeGap: false,
      scrapeFindings: [
        {
          target_url: "https://example.com/used-motorhomes",
          message:
            "Cannot verify robots.txt. Prepare the draft, then acknowledge this uncertainty on the final-run card.",
        },
      ],
    },
  },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByText(/Cannot verify robots.txt/)).toBeVisible();
    await userEvent.click(canvas.getByTestId("final-run-run-now"));
    await expect(args.onAct).toHaveBeenCalledWith("run");
  },
};
