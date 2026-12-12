import type { Meta, StoryObj } from "@storybook/react-vite";
import { seriesColor } from "@ui/lib/viz";
import { expect, fn, userEvent, within } from "storybook/test";
import type { OriginRow } from "@/features/usage/model/usage-model";
import { withI18n } from "@/lib/story-i18n";
import { useUsageFormat } from "./format";
import { OriginLegend } from "./origin-legend";

const ROWS: OriginRow[] = [
  { key: "workflowRuns", flows: [], calls: 40, cost: 8.4, tokens: 120_000, share: 0.6 },
  { key: "chat", flows: [], calls: 22, cost: 4.2, tokens: 64_000, share: 0.3 },
  { key: "authoring", flows: [], calls: 6, cost: 1.4, tokens: 18_000, share: 0.1 },
];

function Legend({ measure, onOpen }: { measure: "cost" | "tokens"; onOpen: (o: string) => void }) {
  const format = useUsageFormat("USD");
  const colors = new Map(ROWS.map((row, index) => [row.key, seriesColor(index)]));
  return (
    <OriginLegend rows={ROWS} colors={colors} measure={measure} format={format} onOpen={onOpen} />
  );
}

const meta = {
  title: "Features/Usage/OriginLegend",
  component: Legend,
  decorators: [withI18n],
  args: { measure: "cost", onOpen: fn() },
} satisfies Meta<typeof Legend>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Cost: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByTestId("usage-origin")).toHaveLength(3);
    const chat = canvasElement.querySelector<HTMLElement>('[data-origin="chat"]');
    if (chat) await userEvent.click(chat);
    await expect(args.onOpen).toHaveBeenCalledWith("chat");
  },
};

export const Tokens: Story = { args: { measure: "tokens" } };
