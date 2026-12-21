import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, userEvent, waitFor } from "storybook/test";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { storyEngine } from "@/lib/story-engine";
import { storyText, withI18n } from "@/lib/story-i18n";
import { TaskNeedsYou } from "./task-needs-you";

const CONVERSATION = "018f4b4a-6d33-7b3a-9c2d-0000000000c1";
const DETAIL = `GET /v1/conversations/${CONVERSATION}`;

const asking = (tool: string, input: Record<string, unknown>) => ({
  status: "awaiting_input",
  messages: [],
  resume_summary: {
    pending_approval: {
      id: "question-1",
      tool_call_id: "call-1",
      tool_name: tool,
      summary: "",
      prompt: { question: "Which report should go out?" },
      expires_at: "2099-01-01T00:00:00Z",
    },
  },
  tool_calls: [
    { id: "call-1", tool, input: { question: "Which report should go out?", ...input } },
  ],
});

const session = {
  principal: { id: "person", role_name: "member" },
  tenant: { id: "story", timezone: "Europe/Berlin" },
  permissions: ["conversation:read", "conversation:write"],
} as unknown as Bootstrap;

const withApp: Decorator = (Story) => (
  <SessionContext.Provider value={session}>
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <div className="p-4">
        <Story />
      </div>
    </QueryClientProvider>
  </SessionContext.Provider>
);

let engine: ReturnType<typeof storyEngine> | null = null;
const serve = (detail: unknown) => () => {
  engine = storyEngine({ [DETAIL]: () => detail });
  return () => engine?.restore();
};

const meta = {
  title: "Features/Chat/TaskNeedsYou",
  component: TaskNeedsYou,
  decorators: [withI18n, withApp],
  args: { conversationId: CONVERSATION, nextStartAt: "2098-01-01T06:00:00Z" },
  beforeEach: serve(asking("ask_user_text", { placeholder: "Weekly report" })),
} satisfies Meta<typeof TaskNeedsYou>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Text: Story = {
  tags: ["visual"],
  play: async ({ canvas }) => {
    await userEvent.type(await canvas.findByTestId("task-answer-text-field"), "Weekly");
    await userEvent.click(canvas.getByTestId("task-answer-text-send"));
    await waitFor(() =>
      expect(engine?.sent.filter((request) => request.method === "POST")).toMatchObject([
        { body: { action: "answer", output: { text: "Weekly" } } },
      ]),
    );
  },
};

export const Choice: Story = {
  tags: ["visual"],
  beforeEach: serve(
    asking("ask_user_choice", {
      options: [
        { value: "weekly", label: "Weekly report" },
        { value: "monthly", label: "Monthly report" },
      ],
    }),
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId("task-answer-choice")).toBeVisible();
  },
};

export const NoLongerOpen: Story = {
  tags: ["visual"],
  beforeEach: serve({ status: "active", messages: [], tool_calls: [], resume_summary: {} }),
  play: async ({ canvas, globals }) => {
    await expect(await canvas.findByTestId("task-answer-note")).toHaveTextContent(
      storyText(globals, "chat.taskAnswer.closed"),
    );
  },
};
