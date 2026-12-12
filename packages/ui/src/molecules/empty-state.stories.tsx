import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import { Workflow } from "lucide-react";
import { expect, fn, userEvent, within } from "storybook/test";
import { moleculesASamples } from "../i18n/samples/molecules-a";
import { EmptyState } from "./empty-state";

const s = moleculesASamples.de.empty;
const onCreate = fn();

const meta = {
  title: "Molecules/EmptyState",
  component: EmptyState,
  args: { icon: Workflow, title: s.title, text: s.text },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { tags: ["visual"] };

export const WithAction: Story = {
  args: { action: <Button onClick={onCreate}>{s.action}</Button> },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: s.action }));
    await expect(onCreate).toHaveBeenCalled();
  },
};

export const TitleOnly: Story = { tags: ["visual"], render: () => <EmptyState title={s.title} /> };

export const Inline: Story = {
  args: {
    inline: true,
    title: s.inline,
    action: (
      <Button size="sm" variant="outline">
        {s.reset}
      </Button>
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(s.inline)).toBeInTheDocument();
  },
};
