import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { storyText, withI18n } from "@/lib/story-i18n";
import { SupportCard } from "./support-card";

const meta = {
  title: "Features/Chat/SupportCard",
  component: SupportCard,
  decorators: [withI18n],
  args: {
    phase: "draft",
    problem: "Saving fails: the workflow “Open issues” timed out.",
    editing: false,
    chips: {
      context: ["@Open issues"],
      lastError: "timeout",
      diagnostics: true,
      screenshot: false,
    },
    reply: null,
    onType: fn(),
    onToggle: fn(),
    onEditing: fn(),
    onSend: fn(),
    onDismiss: fn(),
    onReply: fn(),
    onResolve: fn(),
    onOpenForm: fn(),
  },
} satisfies Meta<typeof SupportCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Draft: Story = {
  tags: ["visual"],
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("article", { name: storyText(globals, "support.title") }),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: storyText(globals, "support.send") }));
    await expect(args.onSend).toHaveBeenCalledTimes(1);
  },
};

export const NeedsApproval: Story = {
  tags: ["visual"],
  args: { approvalNeeded: { workflowId: "wf-support-send" } },
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("support-card-approval")).toHaveTextContent(
      storyText(globals, "support.approvalLink"),
    );
    await expect(
      canvas.getByRole("link", { name: storyText(globals, "support.approvalLink") }),
    ).toHaveAttribute("href", expect.stringContaining("wf-support-send"));
    await userEvent.click(canvas.getByRole("button", { name: storyText(globals, "support.send") }));
    await expect(args.onSend).toHaveBeenCalledTimes(1);
  },
};

export const Editing: Story = {
  tags: ["visual"],
  args: { editing: true, problem: "" },
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("button", { name: storyText(globals, "support.send") }),
    ).toBeDisabled();
    await userEvent.type(
      canvas.getByRole("textbox", { name: storyText(globals, "support.problem") }),
      "x",
    );
    await expect(args.onType).toHaveBeenCalledWith("x");
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "support.editDone") }),
    );
    await expect(args.onEditing).toHaveBeenCalledWith(false);
  },
};

export const ToggleChipsWithKeyboard: Story = {
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    const diagnostics = canvas.getByRole("button", {
      name: storyText(globals, "support.chip.diagnostics"),
    });
    await expect(diagnostics).toHaveAttribute("aria-pressed", "true");
    diagnostics.focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onToggle).toHaveBeenCalledWith("diagnostics");
    await userEvent.tab();
    await expect(
      canvas.getByRole("button", { name: storyText(globals, "support.chip.screenshot") }),
    ).toHaveFocus();
  },
};

export const WithoutScreenshot: Story = {
  args: { chips: { context: [], lastError: null, diagnostics: false, screenshot: null } },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole("button", { name: storyText(globals, "support.chip.screenshot") }),
    ).toBeNull();
  },
};

export const Sending: Story = {
  tags: ["visual"],
  args: { phase: "sending" },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("button", {
        name: new RegExp(storyText(globals, "support.sending").replace(/\s*…$/, "")),
      }),
    ).toBeDisabled();
  },
};

export const QueuedOffline: Story = {
  tags: ["visual"],
  args: { phase: "queued" },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(storyText(globals, "support.queuedHint"))).toBeVisible();
    await expect(
      canvas.queryByRole("button", { name: storyText(globals, "support.send") }),
    ).toBeNull();
  },
};

export const Sent: Story = {
  tags: ["visual"],
  args: { phase: "sent" },
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("status")).toHaveTextContent(
      storyText(globals, "support.phase.sent"),
    );
    await expect(
      canvas.queryByRole("button", { name: storyText(globals, "support.chip.diagnostics") }),
    ).toBeNull();
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "support.notNow") }),
    );
    await expect(args.onDismiss).toHaveBeenCalledTimes(1);
  },
};

export const InProgress: Story = { tags: ["visual"], args: { phase: "inProgress" } };

export const Answered: Story = {
  tags: ["visual"],
  args: {
    phase: "answered",
    reply: {
      text: "The Google permission expired. Sign in again from its settings.",
      at: "10:40",
    },
  },
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(storyText(globals, "support.replyFrom", { time: "10:40" })),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "support.reply") }),
    );
    await expect(args.onReply).toHaveBeenCalledTimes(1);
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "support.resolved") }),
    );
    await expect(args.onResolve).toHaveBeenCalledTimes(1);
  },
};

export const Failed: Story = {
  tags: ["visual"],
  args: { phase: "failed" },
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      storyText(globals, "support.phase.failed"),
    );
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "support.openForm") }),
    );
    await expect(args.onOpenForm).toHaveBeenCalledTimes(1);
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "support.retry") }),
    );
    await expect(args.onSend).toHaveBeenCalledTimes(1);
  },
};
