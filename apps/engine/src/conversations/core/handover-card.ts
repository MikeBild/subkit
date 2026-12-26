import {
  HANDOVER_CARD_KIND,
  type HandoverCard,
  type HandoverChoice,
  type HandoverOutcome,
} from "@shared/device/handover-card.ts";
import { HANDOVER_LABELS } from "@shared/i18n/handover-labels.ts";

export function handoverCardInput(
  card: HandoverCard,
  locale: "de" | "en",
  deadline: Date | null = null,
): Record<string, unknown> & { readonly question: string } {
  const option = (value: HandoverChoice) => ({ value, label: HANDOVER_LABELS[value][locale] });
  return {
    kind: HANDOVER_CARD_KIND,
    question: card.reason,
    options: [option("handed_back"), option("continue_without"), option("stopped")],
    handover: card,
    ...(deadline ? { expires_at: deadline.toISOString() } : {}),
  };
}

export const HANDOVER_CLOSING_MS = 5 * 60_000;

export function handoverDeadline(requested_at: Date, run_deadline: Date | null): Date | null {
  if (run_deadline === null) return null;
  const left = run_deadline.getTime() - requested_at.getTime();
  return new Date(run_deadline.getTime() - Math.min(HANDOVER_CLOSING_MS, Math.max(0, left / 2)));
}

const LOOK = {
  browser:
    "Take a new snapshot and check what they did there, if anything, then continue the task. If the page is empty, open the last address again; what was entered there is gone.",
  computer:
    "Take a new snapshot of the window and check what they did there, if anything, then continue the task.",
} as const;

const OUTCOMES: Readonly<
  Record<HandoverOutcome, (capability: HandoverCard["capability"]) => Record<string, unknown>>
> = {
  handed_back: (capability) => ({
    done: true,
    handed_back: true,
    hint: `The person says they are done. ${LOOK[capability]}`,
  }),
  continue_without: () => ({
    done: false,
    hint: "The person does not want to do this step. Finish what is possible without it and say what stays open. Do not hand over for this again in this task.",
  }),
  answered: (capability) => ({
    done: false,
    hint: `The person wrote a message instead of using the card. Follow what they wrote. They may have used the page or app before: ${LOOK[capability]}`,
  }),
  stopped: () => ({
    done: false,
    error_code: "device_stopped",
    hint: "The person stopped the task here. Do nothing more on the device. Say in one or two sentences what is done and what is still open.",
  }),
};

export function handoverResult(
  card: HandoverCard,
  outcome: HandoverOutcome,
): Record<string, unknown> {
  return { outcome, ...OUTCOMES[outcome](card.capability) };
}
