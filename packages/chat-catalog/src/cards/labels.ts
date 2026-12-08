import type { UiDict } from "../../../ui/src/i18n/de.ts";
import type { FinalRunOutcome, FinalRunPhase } from "./kinds.ts";

export type CardLabels = UiDict["catalog"];

export function finalRunLine(
  card: { phase: FinalRunPhase; outcome?: FinalRunOutcome | undefined },
  labels: CardLabels,
): string {
  return card.phase === "done" && card.outcome
    ? labels.finalRun.outcome[card.outcome]
    : labels.finalRun.phase[card.phase];
}
