import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { de } from "@ui/i18n/de";
import type { RunOutcome } from "@ui/lib/run-history";
import { expect, fn, userEvent, within } from "storybook/test";
import { RunHistory } from "./run-history";

const history: RunOutcome[] = [
  "success",
  "success",
  "none",
  "success",
  "fail",
  "success",
  "success",
  "success",
  "none",
  "success",
  "success",
  "fail",
  "success",
  "success",
];

const open = fn();

const meta = {
  title: "Organisms/RunHistory",
  component: RunHistory,
  args: {
    history,
    total: 12,
    average: "1,8 s",
    runs: [
      { id: "r3", when: "Today 07:00", outcome: "success", duration: "1,6 s", onOpen: open },
      {
        id: "r2",
        when: "Yesterday 07:00",
        outcome: "fail",
        duration: "0,4 s",
        note: "no access to Gmail",
        action: (
          <Button type="button" size="sm" variant="outline">
            Discuss in chat
          </Button>
        ),
      },
      { id: "r1", when: "Mon 07:00", outcome: "success", duration: "2,1 s" },
    ],
  },
} satisfies Meta<typeof RunHistory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("67 %")).toBeVisible();
    await expect(canvas.getByText("12")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Today 07:00" }));
    await expect(open).toHaveBeenCalled();
  },
};

export const ShowAll: Story = {
  args: { onShowAll: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: de.runs.showAll }));
    await expect(args.onShowAll).toHaveBeenCalledTimes(1);
  },
};

export const WithoutRuns: Story = {
  tags: ["visual"],
  args: { history: [], runs: [], average: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(de.runs.empty)).toBeVisible();
    await expect(canvas.getAllByText("–")).toHaveLength(2);
  },
};

export const Loading: Story = {
  tags: ["visual"],
  args: { history: [], runs: [], loading: true, loadingLabel: de.collection.loading },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText(de.runs.empty)).toBeNull();
    await expect(canvas.queryByText("0")).toBeNull();
    await expect(canvas.queryByText("–")).toBeNull();
  },
};

export const HeldRun: Story = {
  args: {
    history: ["success", "held"],
    total: 2,
    runs: [
      {
        id: "held",
        when: "Today 08:00",
        outcome: "held",
        duration: "0,3 s",
        note: "Held · nothing written",
      },
      { id: "sent", when: "Today 07:00", outcome: "success", duration: "1,6 s" },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("100 %")).toBeVisible();
    await expect(canvas.getByText(de.runs.outcome.held)).toBeInTheDocument();
    await expect(
      canvas.getByRole("img", {
        name: de.runs.summary(14, 1, 0, 1),
      }),
    ).toBeVisible();
  },
};
