import type { Meta, StoryObj } from "@storybook/react-vite";
import { SPAN_SAMPLE } from "@ui/test/viz-samples";
import { expect, within } from "storybook/test";
import { SpanTimeline } from "./span-timeline";

const meta = {
  title: "Organisms/SpanTimeline",
  component: SpanTimeline,
  args: { spans: SPAN_SAMPLE.spans, marks: SPAN_SAMPLE.marks, label: "Runs today" },
  tags: ["visual"],
} satisfies Meta<typeof SpanTimeline>;

export default meta;
type Story = StoryObj<typeof meta>;

const fits: Story["play"] = async ({ canvasElement }) => {
  const timeline = canvasElement.querySelector<HTMLElement>("[data-slot=span-timeline]");
  if (!timeline) throw new Error("timeline missing");
  await expect(timeline.scrollWidth).toBeLessThanOrEqual(timeline.clientWidth + 1);
  const box = timeline.getBoundingClientRect();
  for (const bar of timeline.querySelectorAll<HTMLElement>("[data-slot=time-span], span"))
    await expect(bar.getBoundingClientRect().right).toBeLessThanOrEqual(box.right + 1);
};

const at = (width: number): Story => ({
  render: (args) => (
    <div style={{ width }}>
      <SpanTimeline {...args} />
    </div>
  ),
  play: fits,
});

export const Default = at(768);
export const Phone = at(358);
export const Desktop = at(1440);
export const EnglishDark: Story = { ...at(768), globals: { locale: "en", theme: "dark" } };
export const ManySpans: Story = {
  ...at(768),
  args: {
    marks: [],
    spans: Array.from({ length: 60 }, (_, i) => ({
      id: `s${i}`,
      lane: `Workflow ${(i % 12) + 1}`,
      label: `Run ${i + 1}`,
      start: new Date(Date.UTC(2026, 11, 1) + i * 3_600_000 * 2).toISOString(),
      end: new Date(Date.UTC(2026, 11, 1) + i * 3_600_000 * 2 + 2_700_000).toISOString(),
      status: i % 9 === 0 ? ("failed" as const) : ("done" as const),
    })),
  },
};
export const Empty: Story = {
  args: { spans: [], marks: [] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("Keine Daten")).toBeVisible();
  },
};
