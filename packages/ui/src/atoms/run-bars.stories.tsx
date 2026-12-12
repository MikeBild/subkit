import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import type { RunOutcome } from "@ui/lib/run-history";
import { expect, within } from "storybook/test";
import { RunBars } from "./run-bars";

const mixed: RunOutcome[] = [
  "success",
  "success",
  "none",
  "success",
  "fail",
  "success",
  "success",
  "none",
  "success",
  "success",
  "success",
  "none",
  "success",
  "success",
];

const meta = {
  title: "Atoms/RunBars",
  component: RunBars,
  args: { history: mixed, size: "mini" },
  argTypes: { size: { control: "inline-radio", options: ["mini", "large"] } },
} satisfies Meta<typeof RunBars>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Mini: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("img", {
        name: "Letzte 14 Tage: 10 erfolgreich, 1 fehlgeschlagen",
      }),
    ).toBeVisible();
  },
};

export const Large: Story = { tags: ["visual"], args: { size: "large" } };

export const Failing: Story = {
  args: { history: [...mixed.slice(0, 12), "fail", "fail"] },
};

export const NoRuns: Story = {
  args: { history: [] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("img", { name: de.runs.none(14) })).toBeVisible();
  },
};

export const Held: Story = {
  args: { history: ["success", "held", "fail"] },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("img", {
        name: de.runs.summary(14, 1, 1, 1),
      }),
    ).toBeVisible();
  },
};
