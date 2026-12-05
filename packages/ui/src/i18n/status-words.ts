import type { StatusState, TurnPhase } from "@ui/lib/status-vocabulary";

export const STATUS_WORDS = {
  de: {
    preparing: "Bereitet vor",
    running: "Läuft",
    you: "Wartet auf dich",
    service: "Wartet auf einen Dienst",
    done: "Fertig",
    failed: "Fehlgeschlagen",
    stopped: "Gestoppt",
  },
  en: {
    preparing: "Preparing",
    running: "Running",
    you: "Waiting for you",
    service: "Waiting on a service",
    done: "Done",
    failed: "Failed",
    stopped: "Stopped",
  },
} as const satisfies Record<"de" | "en", Record<StatusState, string>>;

export const TURN_PHASE_WORDS = {
  de: {
    context: "Kontext laden",
    thinking: "Modell denkt",
    step: "Schritt {step}/{total} · {name}",
    writing: "Schreibt",
    you: "Wartet auf dich",
  },
  en: {
    context: "Loading context",
    thinking: "Thinking",
    step: "Step {step}/{total} · {name}",
    writing: "Writing",
    you: "Waiting for you",
  },
} as const satisfies Record<"de" | "en", Record<TurnPhase, string>>;
