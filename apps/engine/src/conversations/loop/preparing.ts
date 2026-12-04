import type { TurnEvent, TurnPreparingStage } from "../types.ts";

const PREPARING_LABELS: Record<TurnPreparingStage, string> = {
  context: "loading context",
  skills: "loading skills",
  model: "preparing the model call",
};

export function preparingEvent(stage: TurnPreparingStage): TurnEvent {
  return { type: "activity", phase: "preparing", stage, label: PREPARING_LABELS[stage] };
}

/**
 * Tells a live client what the turn does before the model answers. Before `openTurn` there is
 * no event sink yet, so the event goes straight to `onEvent`; a failing listener never fails
 * the turn.
 */
export function emitPreparing(
  onEvent: ((ev: TurnEvent) => void) | undefined,
  stage: TurnPreparingStage,
): void {
  if (!onEvent) return;
  try {
    onEvent(preparingEvent(stage));
  } catch {}
}
