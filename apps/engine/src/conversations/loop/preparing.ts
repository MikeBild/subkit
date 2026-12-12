import { logger } from "../../logging/index.ts";
import type { TurnEvent, TurnPreparingStage } from "../types.ts";

const PREPARING_LABELS: Record<TurnPreparingStage, string> = {
  context: "loading context",
  skills: "loading skills",
  model: "preparing the model call",
};

export function preparingEvent(stage: TurnPreparingStage): TurnEvent {
  return { type: "activity", phase: "preparing", stage, label: PREPARING_LABELS[stage] };
}

export function emitPreparing(
  onEvent: ((ev: TurnEvent) => void) | undefined,
  stage: TurnPreparingStage,
): void {
  if (!onEvent) return;
  try {
    onEvent(preparingEvent(stage));
  } catch (err) {
    logger.warn({
      module: "conversations",
      action: "preparing_event.listener_threw",
      stage,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
