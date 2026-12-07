import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { organismsSamples } from "@ui/i18n/samples/organisms";
import { uiDicts } from "@ui/lib/ui-context";
import { Mail } from "lucide-react";
import { expect, fn, userEvent, within } from "storybook/test";
import { ToolApprovalCard } from "./tool-approval-card";

const s = organismsSamples.de.toolApproval;
const t = uiDicts.de;

const meta = {
  title: "Organisms/ToolApprovalCard",
  component: ToolApprovalCard,
  args: {
    title: s.title,
    icon: Mail,
    rows: s.rows,
    quote: s.quote,
    onDecision: fn(),
    testId: "approval",
  },
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ToolApprovalCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Pending: Story = { tags: ["visual"] };

export const Approve: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: t.approval.allowOnce }));
    await expect(args.onDecision).toHaveBeenCalledWith(true);
  },
};

export const Deny: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: t.approval.deny }));
    await expect(args.onDecision).toHaveBeenCalledWith(false);
  },
};

export const Busy: Story = {
  args: { busy: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("approval-approve")).toBeDisabled();
    await expect(canvas.getByTestId("approval-decline")).toBeDisabled();
  },
};

export const ApproveDisabled: Story = { args: { approveDisabled: true }, tags: ["visual"] };

export const Allowed: Story = { args: { status: "allowed" }, tags: ["visual"] };

export const Denied: Story = { args: { status: "denied" }, tags: ["visual"] };

export const Minimal: Story = {
  args: { rows: [], quote: undefined, title: undefined, footnote: null, showPending: false },
  tags: ["visual"],
};

export const LongValue: Story = {
  args: { rows: [...s.rows, ["Text", s.longValue]] },
  tags: ["visual"],
};

export const CustomActions: Story = {
  args: {
    actions: (
      <>
        <Button size="sm">{s.saveAndRun}</Button>
        <Button size="sm" variant="outline">
          {s.save}
        </Button>
        <Button size="sm" variant="ghost">
          {s.rephrase}
        </Button>
      </>
    ),
  },
  tags: ["visual"],
};
