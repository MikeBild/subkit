import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import type { Card } from "../cards/kinds.ts";
import { SAMPLE_CARDS } from "../cards/samples.ts";
import {
  cardStateUpdate,
  cardToProgressiveSurface,
  cardToSurface,
  stepUpdate,
} from "../cards/to-surface.ts";
import { A2uiSurface } from "./A2uiSurface.tsx";
import { SurfacePlayer } from "./SurfacePlayer.tsx";
import { createSurfaceStore } from "./surface-store.ts";

const labels = de.catalog;
const finalRun = SAMPLE_CARDS["final-run"];
const form = SAMPLE_CARDS.form;
const status = SAMPLE_CARDS.status;
const progressive = cardToProgressiveSurface(finalRun, labels);

const meta = {
  title: "Catalog/A2uiSurface",
  component: SurfacePlayer,
  tags: ["visual"],
  args: { messages: [cardToSurface(finalRun, labels)], surfaceId: finalRun.id, onAction: fn() },
} satisfies Meta<typeof SurfacePlayer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Complete: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(finalRun.title)).toBeVisible();
    await expect(canvas.getByRole("button", { name: labels.actions.run })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: labels.actions.save })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: labels.actions.not_now })).toBeEnabled();
  },
};

export const FinalRunActing: Story = {
  args: {
    messages: [cardToSurface({ ...finalRun, phase: "acting" }, labels)],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(labels.finalRun.phase.acting)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: labels.actions.run })).toBeNull();
  },
};

export const ProgressiveSkeleton: Story = {
  args: { messages: progressive, step: 1 },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("[aria-busy='true']")).not.toBeNull();
  },
};

export const ProgressiveComponentsWithoutData: Story = {
  args: { messages: progressive, step: 2 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(finalRun.title)).toBeVisible();
    await expect(canvas.getAllByText(labels.loading).length).toBeGreaterThan(0);
  },
};

export const ProgressiveDone: Story = {
  args: { messages: progressive },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText(labels.loading)).toBeNull();
    await expect(canvas.getByText(finalRun.steps[0]?.label ?? "")).toBeVisible();
  },
};

export const LiveStepStatus: Story = {
  args: {
    messages: [
      cardToSurface(status, labels),
      ...stepUpdate(status.id, 1, { status: "ok", ms: 412 }),
      ...stepUpdate(status.id, 2, { status: "running" }),
    ],
    surfaceId: status.id,
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/412/)).toBeVisible();
  },
};

export const Superseded: Story = {
  args: {
    messages: [
      cardToSurface(finalRun, labels),
      ...cardStateUpdate(finalRun.id, "superseded", "card-final-run-0002"),
    ],
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("status")).toHaveTextContent(labels.closed);
    const save = canvas.getByRole("button", { name: labels.actions.save });
    await expect(save).toBeDisabled();
    await userEvent.click(save, { pointerEventsCheck: 0 });
    await expect(args.onAction).not.toHaveBeenCalled();
  },
};

export const EmitsResolvedAction: Story = {
  args: {
    messages: [cardToSurface(SAMPLE_CARDS.choice, labels)],
    surfaceId: SAMPLE_CARDS.choice.id,
  },
  play: async ({ args, canvasElement }) => {
    const option = SAMPLE_CARDS.choice.options[1];
    await userEvent.click(within(canvasElement).getByRole("button", { name: option?.label ?? "" }));
    await expect(args.onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        version: "1.0",
        action: expect.objectContaining({
          name: "choose",
          surfaceId: SAMPLE_CARDS.choice.id,
          timestamp: "2026-12-05T09:00:00.000Z",
          context: { cardId: SAMPLE_CARDS.choice.id, value: option?.value ?? "" },
        }),
      }),
      undefined,
    );
  },
};

export const FormValidation: Story = {
  args: { messages: [cardToSurface(form, labels)], surfaceId: form.id },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const submit = canvas.getByRole("button", { name: labels.actions.submit });
    await expect(submit).toBeDisabled();
    const email = canvas.getByLabelText(form.fields[0]?.label ?? "");
    await userEvent.type(email, "not-an-email");
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(email).toHaveAccessibleDescription(/.+/);
    await userEvent.clear(email);
    await userEvent.type(email, "ops@example.com");
    await expect(email).toHaveAttribute("aria-invalid", "false");
    await waitFor(() => expect(submit).toBeEnabled());
    await userEvent.click(submit);
    await expect(args.onAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: expect.objectContaining({ name: "submit" }) }),
      expect.objectContaining({ version: "1.0" }),
    );
  },
};

function RemountProbe({ card }: { card: Card }) {
  const [store] = useState(() => createSurfaceStore([cardToSurface(card, labels)]));
  const [generation, setGeneration] = useState(0);
  return (
    <div className="flex max-w-xl flex-col gap-3">
      <button
        type="button"
        className="self-start text-sm underline"
        onClick={() => setGeneration(generation + 1)}
      >
        Remount
      </button>
      <A2uiSurface key={generation} store={store} surfaceId={card.id} onAction={fn()} />
    </div>
  );
}

export const InputSurvivesRemount: Story = {
  render: () => <RemountProbe card={form} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText(form.fields[0]?.label ?? ""), "ops@example.com");
    await userEvent.click(canvas.getByRole("button", { name: "Remount" }));
    await expect(canvas.getByLabelText(form.fields[0]?.label ?? "")).toHaveValue("ops@example.com");
  },
};
