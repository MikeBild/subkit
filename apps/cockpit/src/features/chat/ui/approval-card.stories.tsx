import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, fn } from "storybook/test";
import { storyText, withI18n } from "@/lib/story-i18n";
import { ChatApprovalCard } from "./approval-card";

const meta = {
  component: ChatApprovalCard,
  decorators: [
    withI18n,
    (Story) => (
      <QueryClientProvider client={new QueryClient()}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    approval: {
      id: "authorization-hold",
      toolCallId: "oauth-call",
      question: "Have you completed the authorization in your browser?",
      description: null,
      savesInactiveWorkflow: false,
      expiresAt: "2099-01-01T00:00:00Z",
      oauth: "complete",
      authorizationUrl: "https://provider.example.test/authorize",
    },
    busy: false,
    error: false,
    testId: "authorization",
    onDecision: fn(),
  },
} satisfies Meta<typeof ChatApprovalCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Authorization: Story = {
  tags: ["visual"],
  play: async ({ canvas, globals, userEvent, args }) => {
    await expect(
      canvas.getByRole("link", { name: storyText(globals, "chat.oauth.signIn") }),
    ).toHaveAttribute("href", "https://provider.example.test/authorize");
    await expect(canvas.getByText(storyText(globals, "chat.reauth.title"))).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "chat.oauth.check") }),
    );
    await expect(args.onDecision).toHaveBeenCalledWith("authorization-hold", true);
  },
};
