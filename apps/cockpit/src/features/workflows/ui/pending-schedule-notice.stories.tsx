import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ContextType, useState } from "react";
import { expect, within } from "storybook/test";
import { SessionContext } from "@/app/session-context";
import { storyEngine } from "@/lib/story-engine";
import { storyText, withI18n } from "@/lib/story-i18n";
import { PendingScheduleNotice } from "./pending-schedule-notice";

const WORKFLOW = "00000000-0000-4000-8000-000000000001";
const CHAT = "00000000-0000-4000-8000-000000000002";
const PERSON = "00000000-0000-4000-8000-000000000003";

const pending_schedule = {
  cron: "0 7 * * *",
  timezone: "Europe/Berlin",
  workflow_version_id: "00000000-0000-4000-8000-000000000004",
  state: "activation_required",
};

const withPerson: Decorator = (Story) => {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <SessionContext.Provider
      value={{ principal: { id: PERSON } } as unknown as ContextType<typeof SessionContext>}
    >
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    </SessionContext.Provider>
  );
};

const meta = {
  title: "Features/Workflows/PendingScheduleNotice",
  component: PendingScheduleNotice,
  decorators: [withI18n, withPerson],
  args: {
    workflowId: WORKFLOW,
    record: { current_version_id: null, pending_schedule },
    canChat: true,
  },
  beforeEach: () => {
    const engine = storyEngine({
      "GET /v1/conversations": () => ({
        items: [
          {
            id: CHAT,
            status: "awaiting_input",
            owner_id: PERSON,
            target_workflow_id: WORKFLOW,
            hidden: false,
          },
        ],
        next_cursor: null,
      }),
    });
    return () => engine.restore();
  },
} satisfies Meta<typeof PendingScheduleNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FirstConfirmation: Story = {
  play: async ({ canvasElement, globals }) => {
    const link = await within(canvasElement).findByRole("link", {
      name: storyText(globals, "workflowSchedule.waiting.open"),
    });
    await expect(link).toHaveAttribute("href", expect.stringContaining(CHAT));
  },
};

export const ChangedSchedule: Story = {
  args: { record: { current_version_id: "live", pending_schedule } },
};

export const WithoutChat: Story = { args: { canChat: false } };

export const Phone: Story = { globals: { viewport: { value: "phone" } } };
