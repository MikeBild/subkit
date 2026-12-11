import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { MiniBars, ProgressRing, Sparkline } from "./charts";

const s = moleculesASamples.de.charts;
const runs = [4, 6, 5, 9, 7, 12, 10, 8, 14, 11, 13, 16, 12, 18];

const meta = {
  title: "Molecules/Charts",
  component: Sparkline,
  tags: ["visual"],
  args: { data: runs, label: s.runs },
  decorators: [(Story) => <div className="h-32 w-[480px]">{Story()}</div>],
} satisfies Meta<typeof Sparkline>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SparklineDefault: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("img", { name: s.runs })).toBeInTheDocument();
  },
};

export const SparklineFlat: Story = { args: { data: [5, 5, 5, 5, 5, 5] } };

export const SparklineDecorative: Story = { render: () => <Sparkline data={runs} /> };

export const ProgressRingHalf: Story = {
  render: () => <ProgressRing value={3} total={6} label={s.progress(3, 6)} />,
};

export const ProgressRingStates: Story = {
  render: () => (
    <div className="flex gap-4">
      <ProgressRing value={0} total={0} label={s.progress(0, 0)} />
      <ProgressRing value={1} total={4} size={48} label={s.progress(1, 4)} />
      <ProgressRing value={5} total={5} size={96} label={s.progress(5, 5)} />
    </div>
  ),
};

export const MiniBarsDefault: Story = {
  render: () => <MiniBars data={[12, 18, 9, 22, 15, 27, 31]} label={s.weekly} />,
};

export const MiniBarsEmpty: Story = {
  render: () => <MiniBars data={[0, 0, 0, 0, 0]} label={s.weekly} />,
};

export const MiniBarsMany: Story = {
  render: () => (
    <MiniBars data={Array.from({ length: 40 }, (_, i) => (i * 7) % 23)} label={s.weekly} />
  ),
};
