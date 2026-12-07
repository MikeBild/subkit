import { RESULT_SAMPLES } from "@catalog/cards/result-samples.ts";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { ChatPreviewResultView, ChatRunResultView } from "./run-result-card";

const RUN_ID = "0193f1c2-7a3b-7c11-8d2e-6f2a9b1c4d70";

const detail = {
  status: "succeeded",
  workflow_name: "Berlin Wetter nach Tag",
  started_at: "2026-12-07T10:36:02.000Z",
  finished_at: "2026-12-07T10:36:02.156Z",
  record_links: [],
};

const meta = {
  title: "Features/Chat/RunResultCard",
  component: ChatRunResultView,
  decorators: [
    withI18n,
    (Story) => (
      <div style={{ maxWidth: 576 }}>
        <Story />
      </div>
    ),
  ],
  tags: ["visual"],
  args: {
    executionId: RUN_ID,
    detail,
    output: JSON.stringify(RESULT_SAMPLES.record.data),
    testId: "card",
  },
} satisfies Meta<typeof ChatRunResultView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Record: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Berlin Wetter nach Tag")).toBeVisible();
    await expect(canvas.getByText(/^6,1\s°C$/)).toBeVisible();
    await expect(canvas.getByTestId("card-run")).toHaveAttribute("href", `/cockpit/runs/${RUN_ID}`);
  },
};

export const RecordEnglish: Story = {
  globals: { locale: "en" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/^6\.1\s°C$/)).toBeVisible();
  },
};

export const Table: Story = {
  args: {
    detail: { ...detail, workflow_name: "Meine offenen Jira-Tickets" },
    output: JSON.stringify(RESULT_SAMPLES.table.data.slice(0, 12)),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("Liste · 12 Einträge")).toBeVisible();
  },
};

export const Failed: Story = {
  args: {
    detail: { ...detail, status: "failed", workflow_name: "Meine offenen Jira-Tickets" },
    output: null,
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("[data-state=failed]")).not.toBeNull();
  },
};

export const TestRunPreview: StoryObj<typeof ChatPreviewResultView> = {
  render: (args) => <ChatPreviewResultView {...args} />,
  args: {
    output: RESULT_SAMPLES.record.data,
    executionId: "0193f1c2-7a3b-7c11-8d2e-6f2a9b1c4d71",
    testId: "preview",
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("Leichter Regen")).toBeVisible();
  },
};
