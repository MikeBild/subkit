import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { StoryHarness } from "@/app/story-harness";
import { translate } from "@/lib/i18n";
import { WebhookSecret } from "./webhook-secret";

const meta = {
  title: "Features/Workflows/WebhookSecret",
  component: WebhookSecret,
  args: {
    hookId: "00000000-0000-4000-8000-000000000013",
    workflowId: "00000000-0000-4000-8000-000000000001",
    missing: true,
    canSet: true,
    testId: "webhook-secret-0",
  },
  render: (args, context) => (
    <StoryHarness locale={context.globals.locale === "en" ? "en" : "de"} seed={[]}>
      {() => <WebhookSecret {...args} />}
    </StoryHarness>
  ),
} satisfies Meta<typeof WebhookSecret>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Missing: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId("webhook-secret-0-missing")).toBeVisible();
    await expect(canvas.getByLabelText(translate("de", "webhookSecret.set"))).toBeVisible();
  },
};

export const Stored: Story = {
  args: { missing: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByLabelText(translate("de", "webhookSecret.set"))).toBeVisible();
    await expect(canvas.queryByTestId("webhook-secret-0-missing")).toBeNull();
  },
};

export const ReadOnly: Story = {
  args: { canSet: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId("webhook-secret-0-missing")).toHaveTextContent(
      translate("de", "webhookSecret.askEditor"),
    );
    await expect(canvas.queryByLabelText(translate("de", "webhookSecret.set"))).toBeNull();
  },
};
