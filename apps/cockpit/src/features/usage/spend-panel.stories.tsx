import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import { withI18n } from "@/lib/story-i18n";
import { SpendPanelView } from "./spend-panel";

const meta = {
  title: "Features/Usage/SpendPanelView",
  component: SpendPanelView,
  decorators: [withI18n],
  args: {
    panel: {
      state: "ok",
      spent: 12.4,
      limit: 50,
      pct: 25,
      tone: "success",
      canRaise: false,
      canContinue: false,
      choices: [],
    },
    usd: (amount: number) => `${amount.toFixed(2)} $`,
    intent: null,
    saving: false,
    saveError: null,
    onRaise: fn(),
    onContinue: fn(),
  },
} satisfies Meta<typeof SpendPanelView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithinBudget: Story = {
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[data-slot="meter"]')).not.toBeNull();
  },
};

export const Reached: Story = {
  args: {
    panel: {
      state: "reached",
      spent: 52,
      limit: 50,
      pct: 104,
      tone: "danger",
      canRaise: true,
      canContinue: true,
      choices: [200, 0],
    },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("us-spend-continue")).toBeTruthy();
  },
};

export const NoLimit: Story = {
  args: {
    panel: {
      state: "ok",
      spent: 3,
      limit: null,
      pct: null,
      tone: "neutral",
      canRaise: false,
      canContinue: false,
      choices: [],
    },
  },
};

export const Loading: Story = { args: { panel: null, loading: true } };
