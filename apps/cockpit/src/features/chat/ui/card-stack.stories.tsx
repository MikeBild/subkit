import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { storyText, withI18n } from "@/lib/story-i18n";
import { cardIdOf, EMPTY_CARD_FLOW, reduceCardFlow, type ServerCard } from "../model/card-flow";
import { later, serverCard } from "../model/card-samples";
import { cardStackOf } from "../model/card-stack";
import { ChatCardStack } from "./card-stack";

const LABELS = { support: "Report a problem", status: "Report a problem" };

const report = {
  report: {
    problem: "Saving fails: timeout.",
    context: { conversation_id: "conversation-1", error_code: "timeout" },
    diagnostics: { route: "/chat/conversation-1" },
  },
};

function stackOf(cards: ServerCard[], events: Parameters<typeof reduceCardFlow>[1][] = []) {
  const flow = [{ type: "received", cards } as const, ...events].reduce(
    reduceCardFlow,
    EMPTY_CARD_FLOW,
  );
  return cardStackOf(flow, [], LABELS);
}

const SAVE_DAILY = "Save daily at 8 AM?";

const choice = serverCard({
  id: "choice-1",
  elicitation_id: "choice-1",
  kind: "choice",
  question: "How often should the workflow run?",
  state: "superseded",
  superseded_by: "confirm-2",
  input: {
    options: [
      { value: "daily", label: "Daily" },
      { value: "weekly", label: "Weekly" },
    ],
  },
});

const meta = {
  title: "Features/Chat/CardStack",
  component: ChatCardStack,
  decorators: [withI18n],
  args: { stack: { closed: [], support: [] }, onAct: fn(), onReply: fn() },
} satisfies Meta<typeof ChatCardStack>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Superseded: Story = {
  tags: ["visual"],
  args: {
    stack: stackOf([choice, serverCard({ id: "confirm-2", question: SAVE_DAILY })]),
  },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(storyText(globals, "card.superseded", { title: SAVE_DAILY })),
    ).toBeVisible();
    for (const option of canvas.queryAllByRole("radio")) await expect(option).toBeDisabled();
  },
};

export const Expired: Story = {
  tags: ["visual"],
  args: {
    stack: stackOf([serverCard({ state: "expired", reason: "deadline_passed" })]),
  },
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(storyText(globals, "card.expiredDeadline"))).toBeVisible();
    await expect(canvas.getByText("Save?")).toBeVisible();
  },
};

export const ConfirmedByTyping: Story = {
  args: {
    stack: stackOf(
      [serverCard()],
      [
        { type: "typed", cardId: cardIdOf(serverCard()), text: "ja" },
        { type: "settled", card: serverCard({ state: "fulfilled", updated_at: later(1) }) },
      ],
    ),
  },
  play: async ({ canvasElement, globals }) => {
    await expect(
      within(canvasElement).getByText(storyText(globals, "card.typed", { text: "ja" })),
    ).toBeVisible();
  },
};

export const SupportDraftFromAgent: Story = {
  tags: ["visual"],
  args: {
    stack: stackOf([
      serverCard({ id: "support-1", kind: "support", tool_name: "report_problem", input: report }),
    ]),
  },
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(storyText(globals, "support.chip.lastError"))).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: storyText(globals, "support.send") }));
    await expect(args.onAct).toHaveBeenCalledWith("support-1", { action: "send" });
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "support.notNow") }),
    );
    await expect(args.onAct).toHaveBeenCalledWith("support-1", { action: "dismiss" });
  },
};

export const EditedSupportDraft: Story = {
  args: SupportDraftFromAgent.args,
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: storyText(globals, "support.edit") }));
    const field = canvas.getByRole("textbox", { name: storyText(globals, "support.problem") });
    await userEvent.clear(field);
    await userEvent.type(field, "Saving hangs");
    await userEvent.click(canvas.getByRole("button", { name: storyText(globals, "support.send") }));
    await expect(args.onAct).toHaveBeenCalledWith("support-1", {
      action: "send",
      output: { problem: "Saving hangs" },
    });
  },
};

export const SupportAnswered: Story = {
  tags: ["visual"],
  args: {
    stack: {
      closed: [],
      support: [
        {
          id: cardIdOf({ id: "status-1" }),
          phase: "answered",
          problem: "Saving fails: timeout.",
          context: [],
          lastError: "timeout",
          reply: { text: "Sign in again from its settings.", at: "10:40" },
          busy: false,
          failed: false,
          refused: false,
          approvalNeeded: null,
        },
      ],
    },
  },
  play: async ({ args, canvasElement, globals }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "support.reply") }),
    );
    await expect(args.onReply).toHaveBeenCalledTimes(1);
    await userEvent.click(
      canvas.getByRole("button", { name: storyText(globals, "support.resolved") }),
    );
    await expect(canvas.queryByTestId("support-card-status-1")).toBeNull();
  },
};
