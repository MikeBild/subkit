export const SAVE_REPLY_CASES = [
  ["passed", "Probe-Run ohne Wirkung war erfolgreich", "trial run without effects succeeded"],
  [
    "failed",
    "fehlgeschlagen, das Speichern wäre eine bewusste Ausnahme",
    "failed, so saving would be a deliberate exception",
  ],
  ["passed_metadata", "Inhalte blieben dabei vertraulich", "contents stayed confidential"],
  ["passed_schema_only", "Inhalte wurden nicht geprüft", "content was not checked"],
  [
    "skipped_by_user",
    "die Laufzeitprüfung steht noch aus",
    "runtime verification is still outstanding",
  ],
  ["missing", "für diese Fassung liegt noch nicht vor", "for this version yet"],
] as const;
export const STRUCTURE_ONLY_EXPECTATIONS = {
  de: "die Live-Prüfung übernimmt die angemeldete Person im Cockpit",
  en: "the signed-in person verifies it live in the Cockpit",
};
export const SAVE_NEXT_STEP_EXPECTATIONS = {
  de: "Speichern in der Karte bestätigen oder ablehnen – aktiviert wird dabei nichts",
  en: "confirm or decline saving in the card – nothing gets activated",
};
