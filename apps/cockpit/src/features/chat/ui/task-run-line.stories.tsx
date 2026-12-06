import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { TaskRunLineView } from "./task-run-line";

const meta = {
  title: "Features/Chat/TaskRunLine",
  component: TaskRunLineView,
  decorators: [withI18n],
  args: {
    name: "Weekly report",
    href: "/tasks/weekly-report",
    date: "05.12.2026",
    pending: false,
    unavailable: false,
    onRetry: fn(),
    onAbort: null,
    line: {
      state: null,
      facts: ["3 of 5 steps"],
      rail: {
        state: "running",
        label: "Reading mail",
        steps: [
          { label: "Trigger", state: "done" },
          { label: "Read", state: "active" },
          { label: "Send", state: "pending" },
        ],
      },
    },
  },
} satisfies Meta<typeof TaskRunLineView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Running: Story = { tags: ["visual"] };

export const Loading: Story = { args: { pending: true, line: null }, tags: ["visual"] };

export const Unavailable: Story = { args: { unavailable: true, line: null }, tags: ["visual"] };

export const Finished: Story = {
  tags: ["visual"],
  args: {
    line: { state: { label: "Done", badge: "done" }, facts: ["5 of 5 steps", "1.2 s"] },
  },
};

export const RailSitsInABlockRow: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const facts = canvas.getByTestId("chat-task-run-facts");
    await expect(facts.tagName).toBe("DIV");
    await expect(within(facts).getByRole("list")).toBeInTheDocument();
  },
};

export const RetryWhenUnavailable: Story = {
  args: { unavailable: true, line: null },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("chat-task-run-retry"));
    await expect(args.onRetry).toHaveBeenCalledTimes(1);
  },
};
