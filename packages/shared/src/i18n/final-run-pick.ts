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
    probed:
      "Der Probe-Run hat geklappt. Ein Klick auf der Karte oder ein „ja“ speichert den Workflow, schaltet ihn im Echtbetrieb ein und startet den ersten Run.",
    ready:
      "Ein Klick auf der Karte oder ein „ja“ speichert den Workflow, schaltet ihn im Echtbetrieb ein und startet den ersten Run.",
    rule: "Die Regel „{rule}“ deckt diesen Workflow, deshalb war kein Klick nötig. Was passiert ist, steht auf der Karte.",
    unchanged:
      "Version {version} ist live. Die Änderung erweitert nichts: gleiche Verbindungen, Schreibziele, Empfänger und Auslöser. Deshalb gilt deine bestehende Freigabe weiter, eine neue Bestätigung war nicht nötig.",
    question: "Speichern, im Echtbetrieb einschalten und einmal ausführen?",
    summary: "Speichern, einschalten und ausführen",
    linkText:
      "Der Probe-Run hat geklappt. Öffne den Link in SubKit: Dort speicherst du den Workflow, schaltest ihn im Echtbetrieb ein und startest den ersten Run.",
    linkLine: "Öffne den Link und bestätige dort den finalen Run in SubKit.",
    linkLabel: "In SubKit öffnen",
    turnOn: {
      probed:
        "Der Probe-Run hat geklappt. Ein Klick auf der Karte oder ein „ja“ speichert den Workflow und schaltet ihn im Echtbetrieb ein. Er läuft dann bei seinem nächsten Auslöser.",
      ready:
        "Ein Klick auf der Karte oder ein „ja“ speichert den Workflow und schaltet ihn im Echtbetrieb ein. Er läuft dann bei seinem nächsten Auslöser.",
      question: "Speichern und im Echtbetrieb einschalten?",
      summary: "Speichern und einschalten",
    },
  },
  en: {
    probed:
      "The trial run worked. One click on the card or a “yes” saves the workflow, turns it on in production and starts the first run.",
    ready:
      "One click on the card or a “yes” saves the workflow, turns it on in production and starts the first run.",
    rule: "The rule “{rule}” covers this workflow, so no click was needed. The card shows what happened.",
    unchanged:
      "Version {version} is live. The change widens nothing: same connections, write targets, recipients and trigger. Your existing approval carries over, so no new confirmation was needed.",
    question: "Save, turn on in production and run once?",
    summary: "Save, turn on and run",
    linkText:
      "The trial run worked. Open the link in SubKit: there you save the workflow, turn it on in production and start the first run.",
    linkLine: "Open the link and confirm the final run in SubKit.",
    linkLabel: "Open in SubKit",
    turnOn: {
      probed:
        "The trial run worked. One click on the card or a “yes” saves the workflow and turns it on in production. It then runs at its next trigger.",
      ready:
        "One click on the card or a “yes” saves the workflow and turns it on in production. It then runs at its next trigger.",
      question: "Save and turn on in production?",
      summary: "Save and turn on",
    },
  },
} as const;

export function finalRunUnchangedText(locale: "de" | "en", version: number): string {
  return FINAL_RUN_CARD_COPY[locale].unchanged.replace("{version}", String(version));
}

export function finalRunRuleText(locale: "de" | "en", rule: string): string {
  return FINAL_RUN_CARD_COPY[locale].rule.replace("{rule}", rule);
}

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
