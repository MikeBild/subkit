import type { HandoverChoice } from "../device/handover-card.ts";

export const HANDOVER_LABELS: Readonly<
  Record<HandoverChoice, { readonly de: string; readonly en: string }>
> = {
  handed_back: { de: "Fertig, weitermachen", en: "Done, continue" },
  continue_without: { de: "Schritt überspringen", en: "Skip this step" },
  stopped: { de: "Stoppen", en: "Stop" },
};
