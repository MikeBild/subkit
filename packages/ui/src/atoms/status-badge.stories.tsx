import type { Meta, StoryObj } from "@storybook/react-vite";
import { STATUS_STATES, STATUS_WORDS } from "@ui/lib/status-vocabulary";
import { expect, within } from "storybook/test";
import { StatusBadge } from "./status-badge";

const meta = {
  title: "Atoms/StatusBadge",
  component: StatusBadge,
  args: { state: "running" },
  argTypes: { state: { control: "select", options: STATUS_STATES } },
} satisfies Meta<typeof StatusBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  tags: ["visual"],
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(STATUS_WORDS.de.running)).toBeVisible();
  },
};

export const AllStates: Story = {
  tags: ["visual"],
  render: () => (
    <div className="flex flex-wrap gap-2">
      {STATUS_STATES.map((state) => (
        <StatusBadge key={state} state={state} />
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const badges = canvasElement.querySelectorAll("[data-slot=status-badge]");
    await expect(badges.length).toBe(STATUS_STATES.length);
  },
};

export const EnglishDarkWithDetail: Story = {
  tags: ["visual"],
  globals: { locale: "en", theme: "dark" },
  args: { state: "failed", detail: "Step 3 of 5" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("Failed · Step 3 of 5")).toBeVisible();
  },
};

export const NarrowTruncates: Story = {
  render: () => (
    <div style={{ width: 120 }}>
      <StatusBadge state="service" detail="Waiting for the payment provider to answer" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const badge = canvasElement.querySelector<HTMLElement>("[data-slot=status-badge]");
    await expect(badge?.getBoundingClientRect().width).toBeLessThanOrEqual(121);
  },
};
