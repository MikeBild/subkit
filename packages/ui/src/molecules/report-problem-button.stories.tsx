import type { Meta, StoryObj } from "@storybook/react-vite";
import { deSamples as S } from "@ui/i18n/samples";
import { expect, fn, userEvent, within } from "storybook/test";
import { ReportProblemButton } from "./report-problem-button";

const meta = {
  title: "Molecules/ReportProblemButton",
  component: ReportProblemButton,
  args: { text: S.reportText, onReport: fn() },
} satisfies Meta<typeof ReportProblemButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  tags: ["visual"],
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Problem melden" }));
    await expect(args.onReport).toHaveBeenCalledWith(args.text);
  },
};

export const Ghost: Story = { args: { variant: "ghost" } };

export const WithoutChannel: Story = {
  render: (args) => <ReportProblemButton text={args.text} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("button")).toBeNull();
  },
};
