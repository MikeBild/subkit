import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { expect, fn, within } from "storybook/test";
import type { Card } from "../cards/kinds.ts";
import { SAMPLE_CARDS } from "../cards/samples.ts";
import { cardToSurface } from "../cards/to-surface.ts";
import { SurfacePlayer } from "./SurfacePlayer.tsx";

const labels = de.catalog;

const meta = {
  title: "Catalog/Card kinds",
  component: SurfacePlayer,
  tags: ["visual"],
  args: { messages: [], surfaceId: "", onAction: fn() },
} satisfies Meta<typeof SurfacePlayer>;

export default meta;
type Story = StoryObj<typeof meta>;

function kind(card: Card): Story {
  return {
    args: { messages: [cardToSurface(card, labels)], surfaceId: card.id },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await expect(canvas.getAllByText(card.title)[0]).toBeVisible();
      await expect(canvas.queryByText(labels.validation.invalid)).toBeNull();
      await expect(canvasElement.querySelector(`[data-state='${card.state}']`)).not.toBeNull();
    },
  };
}

export const Choice = kind(SAMPLE_CARDS.choice);
export const Multi = kind(SAMPLE_CARDS.multi);
export const Form = kind(SAMPLE_CARDS.form);
export const FinalRun = kind(SAMPLE_CARDS["final-run"]);
export const Preview = kind(SAMPLE_CARDS.preview);
export const Result = kind(SAMPLE_CARDS.result);
export const Status = kind(SAMPLE_CARDS.status);
export const Explain = kind(SAMPLE_CARDS.explain);
export const SecretOnce = kind(SAMPLE_CARDS["secret-once"]);
export const Support = kind(SAMPLE_CARDS.support);
