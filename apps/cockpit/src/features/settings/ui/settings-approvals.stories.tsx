import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { ConfirmedWorkflows } from "./settings-approvals";

const withQuery: Decorator = (Story) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } })}
  >
    <Story />
  </QueryClientProvider>
);

const meta = {
  title: "Features/Settings/ConfirmedWorkflows",
  component: ConfirmedWorkflows,
  decorators: [withI18n, withQuery],
} satisfies Meta<typeof ConfirmedWorkflows>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = {
  tags: ["visual"],
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId("settings-confirmed-loading")).toBeVisible();
  },
};
