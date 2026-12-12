import type { Meta, StoryObj } from "@storybook/react-vite";
import { withI18n } from "@/lib/story-i18n";
import { ModelCheckLineView } from "./model-check-line";

const base = {
  connection_id: "11111111-1111-4111-8111-111111111111",
  model: "gpt-4.1",
  checked_at: null,
};

const meta = {
  title: "Features/Chat/ModelCheckLine",
  component: ModelCheckLineView,
  decorators: [withI18n],
  args: { check: { ...base, status: "pending" } },
} satisfies Meta<typeof ModelCheckLineView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const CheckRunning: Story = {};

export const CheckRunningEnglish: Story = { globals: { locale: "en" } };

export const CheckFailed: Story = {
  args: {
    check: {
      ...base,
      status: "failed",
      code: "ai_connection_quota_exhausted",
      reason: "You exceeded your current quota, please check your plan and billing details.",
      suggested_model: "gpt-4.1-nano",
    },
  },
};

export const CheckFailedEnglish: Story = {
  args: CheckFailed.args,
  globals: { locale: "en" },
};
