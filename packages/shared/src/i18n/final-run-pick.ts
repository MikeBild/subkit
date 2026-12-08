export const FINAL_RUN_PICK_KIND = "final_run_pick";

export const FINAL_RUN_PICK_COPY = {
  de: {
    question: "Es sind mehrere Karten offen. Welche meinst du?",
    summary: "Welche Karte meinst du?",
  },
  en: {
    question: "Several cards are open. Which one do you mean?",
    summary: "Which card do you mean?",
  },
} as const;

export const FINAL_RUN_CARD_COPY = {
  de: {
    text: "Der Probe-Run hat geklappt. Ein Klick auf der Karte speichert den Workflow, schaltet ihn im Echtbetrieb ein und startet den ersten Run.",
    question: "Speichern, im Echtbetrieb einschalten und einmal ausführen?",
    summary: "Speichern, einschalten und ausführen",
    linkText:
      "Der Probe-Run hat geklappt. Öffne den Link in SubKit: Dort speicherst du den Workflow, schaltest ihn im Echtbetrieb ein und startest den ersten Run.",
    linkLine: "Öffne den Link und bestätige dort den finalen Run in SubKit.",
    linkLabel: "In SubKit öffnen",
  },
  en: {
    text: "The trial run worked. One click on the card saves the workflow, turns it on in production and starts the first run.",
    question: "Save, turn on in production and run once?",
    summary: "Save, turn on and run",
    linkText:
      "The trial run worked. Open the link in SubKit: there you save the workflow, turn it on in production and start the first run.",
    linkLine: "Open the link and confirm the final run in SubKit.",
    linkLabel: "Open in SubKit",
  },
} as const;

export const FINAL_RUN_SAVE_ONLY: ReadonlySet<string> = new Set([
  "speichern",
  "ja speichern",
  "bitte speichern",
  "ja bitte speichern",
  "save",
  "save it",
  "yes save",
  "yes save it",
  "nur speichern",
  "erstmal nur speichern",
  "erst mal nur speichern",
  "bitte nur speichern",
  "ja nur speichern",
  "ja aber nur speichern",
  "nur sichern",
  "speichern ohne ausführen",
  "speichern aber nicht ausführen",
  "nicht ausführen nur speichern",
  "only save",
  "just save",
  "save only",
  "just save it",
  "only save it",
  "yes only save",
  "yes just save",
  "save but don't run",
  "save without running",
  "save it but don't run it",
]);
