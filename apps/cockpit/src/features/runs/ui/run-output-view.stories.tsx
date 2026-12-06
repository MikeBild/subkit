import { RESULT_SAMPLES } from "@catalog/cards/result-samples.ts";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { expect, within } from "storybook/test";
import { RunOutputView } from "./run-output-view";

const meta = {
  title: "Features/Runs/RunOutputView",
  component: RunOutputView,
  tags: ["visual"],
  args: { value: RESULT_SAMPLES.table.data, label: "Output of step export", testId: "run-output" },
} satisfies Meta<typeof RunOutputView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TableOutput: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("article", { name: "Output of step export" })).toBeVisible();
  },
};

export const JsonTextOutput: Story = {
  args: { value: JSON.stringify(RESULT_SAMPLES.object.data) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "address" })).toBeVisible();
  },
};

export const DeclaredFile: Story = {
  args: { value: RESULT_SAMPLES.file },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("link", { name: new RegExp(de.catalog.result.download) }),
    ).toBeVisible();
  },
};

export const NoOutput: Story = {
  args: { value: null },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("[data-testid=run-output]")).toBeNull();
  },
};
