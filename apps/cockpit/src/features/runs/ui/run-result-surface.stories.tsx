import { RESULT_SAMPLES } from "@catalog/cards/result-samples.ts";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { CompactResult, RunLink, RunMetaLine, RunResultPanel } from "./run-result-surface";

const RUN = "0193f1c2-7a3b-7c11-8d2e-6f2a9b1c4d70";

const meta = {
  title: "Features/Runs/RunResultSurface",
  component: RunResultPanel,
  decorators: [withI18n],
  tags: ["visual"],
  args: {
    title: "Berlin Wetter nach Tag",
    testId: "surface",
    line: (
      <RunMetaLine
        state="done"
        startedAt="2026-12-07T10:36:02Z"
        parts={["156 ms", "Echtbetrieb"]}
        timeZone="Europe/Berlin"
        testId="surface-meta"
      />
    ),
    children: (
      <>
        <CompactResult value={RESULT_SAMPLES.record.data} testId="surface-output" />
        <RunLink executionId={RUN} testId="surface-run" />
      </>
    ),
  },
} satisfies Meta<typeof RunResultPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Done: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("surface-meta")).toHaveTextContent("156 ms");
    await expect(canvas.getByText("Leichter Regen")).toBeVisible();
    await expect(canvas.getByTestId("surface-run")).toHaveAttribute("href", `/cockpit/runs/${RUN}`);
  },
};

export const Failed: Story = {
  args: {
    line: (
      <RunMetaLine
        state="failed"
        startedAt={null}
        parts={["0,4 s"]}
        timeZone="Europe/Berlin"
        testId="surface-meta"
      />
    ),
    children: <RunLink executionId={RUN} testId="surface-run" />,
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("[data-state=failed]")).not.toBeNull();
  },
};
