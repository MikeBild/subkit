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
    await expect(canvas.getByText(args.approval.question, { exact: false })).toBeVisible();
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

export const ExternalWrite: Story = {
  args: {
    approval: {
      ...meta.args.approval,
      oauth: undefined,
      authorizationUrl: undefined,
      kind: "external_write",
      question: "Allow describe_catalog?",
      externalTool: { connector: "Catalog", tool: "describe_catalog", server_claim: "Read-only" },
    },
  },
  play: async ({ canvas, globals, userEvent, args }) => {
    await expect(canvas.getByText(storyText(globals, "chat.externalWrite.title"))).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "chat.approval.decline") }),
    );
    await expect(args.onDecision).toHaveBeenCalledWith("authorization-hold", false);
  },
};

export const Retrieval: Story = {
  args: {
    approval: {
      ...meta.args.approval,
      oauth: undefined,
      authorizationUrl: undefined,
      kind: "generic",
      question: "Read the catalog resource?",
      externalTool: { connector: "Catalog", tool: "read_resource" },
    },
  },
  play: async ({ canvas, globals, userEvent, args }) => {
    await expect(canvas.getByText(storyText(globals, "chat.decision.title"))).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "chat.approval.approve") }),
    );
    await expect(args.onDecision).toHaveBeenCalledWith("authorization-hold", true);
  },
};

export const HeldWrites: Story = {
  args: {
    approval: {
      ...meta.args.approval,
      oauth: undefined,
      authorizationUrl: undefined,
      kind: "external_write",
      heldWrites: true,
      question:
        'Workflow "publish-demo" previewed 1 write step — nothing has been written yet. Perform it now?',
    },
  },
  play: async ({ canvas, globals, userEvent, args }) => {
    await expect(canvas.getByText(args.approval.question)).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "chat.approval.approve") }),
    );
    await expect(args.onDecision).toHaveBeenCalledWith("authorization-hold", true);
  },
};

const onDevice = {
  ...meta.args.approval,
  oauth: undefined,
  authorizationUrl: undefined,
  kind: "generic" as const,
  question: "Click “Send” in the browser?",
  device: {
    device_id: "11111111-1111-4111-8111-111111111111",
    capability: "browser" as const,
    target: "“Send” on mail.example.com",
    deadline_at: "2099-01-01T00:00:00Z",
  },
};

export const DeviceSending: Story = {
  args: {
    approval: { ...onDevice, deviceAsk: { reason: "always_ask", detail: "sending" } },
  },
  play: async ({ canvas, globals, userEvent, args }) => {
    await expect(canvas.getByText(storyText(globals, "chat.policy.ask.sending"))).toBeVisible();
    const approve = canvas.getByRole("button", {
      name: storyText(globals, "chat.approval.approve"),
    });
    approve.focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onDecision).toHaveBeenCalledWith("authorization-hold", true);
  },
};

export const DeviceUnnamedRecipient: Story = {
  args: {
    approval: {
      ...onDevice,
      deviceAsk: { reason: "value_not_given", detail: "adds the address ben@example.com" },
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("ben@example.com")).toBeVisible();
  },
};
