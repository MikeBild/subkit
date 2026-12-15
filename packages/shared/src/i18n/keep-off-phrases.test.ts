import { describe, expect, test } from "bun:test";
import { keepsWorkflowOff, mentionsPreview, mentionsPreviewOnly } from "./keep-off-phrases.ts";

describe("keepsWorkflowOff", () => {
  for (const message of [
    "Speichere die Änderung, aber schalte den Workflow nicht ein.",
    "Nicht einschalten, ich teste erst selbst.",
    "Lege es als deaktivierten Entwurf ab.",
    "Die neue Version bitte nicht anwenden.",
    "Kein Live-Run, und bitte keine Abschlusskarte.",
    "Bitte keinen run_workflow aufrufen.",
    "dry_run_workflow ist ok, run_workflow nicht.",
    "Wende die Version nicht an.",
    "Keep it disabled for now.",
    "Don't turn the workflow on yet.",
    "Leave them switched off.",
    "Save it as a disabled draft.",
    "A trial run is fine, but do not start a live run.",
    "Don't run it in production yet.",
    "Bitte nicht im Echtbetrieb starten.",
  ]) {
    test(`keeps it off: ${message}`, () => {
      expect(keepsWorkflowOff(message)).toBe(true);
    });
  }

  for (const message of [
    "Schalte ihn bitte ein.",
    "Wende die neue Version an und schalte den Workflow ein.",
    "Kein Problem, schalte ihn ein.",
    "Warum schaltet sich der Workflow nicht ein?",
    "Wieso kann ich die Version nicht anwenden?",
    "Turn the workflow on now.",
    "Führe ihn jetzt aus, aber aktiviere die Pagination nicht.",
    "Führe ihn jetzt aus, aber wende den Rabatt nicht an.",
    "Starte ihn jetzt, aber nicht das Logging aktivieren.",
    "Schalte ihn ein, aber schalte das Debugging nicht ein.",
    "Run it now, but don't apply the discount twice.",
    "Start it and never enable verbose logging.",
    "Keep the cache disabled and run it.",
    "Run the workflow now and do not apply the filter on weekends.",
  ]) {
    test(`does not keep it off: ${message}`, () => {
      expect(keepsWorkflowOff(message)).toBe(false);
    });
  }
});

describe("mentionsPreviewOnly", () => {
  for (const message of [
    "Was hat der Probe-Run ergeben?",
    "Starte bitte nur einen Testlauf.",
    "Mach einen Prüf-Run mit 24 Stunden.",
    "Zeig mir den Run-Status des Probelaufs.",
    "Rerun the dry run.",
    "Preview it with the new input.",
    "Zeig mir die Vorschau.",
  ]) {
    test(`preview only: ${message}`, () => {
      expect(mentionsPreviewOnly(message)).toBe(true);
    });
  }

  for (const message of [
    "Nach dem Probe-Run bitte im Echtbetrieb starten.",
    "Probelauf ok, jetzt einschalten.",
    "After the trial run, turn it on.",
  ]) {
    test(`preview plus a live request: ${message}`, () => {
      expect(mentionsPreview(message)).toBe(true);
      expect(mentionsPreviewOnly(message)).toBe(false);
    });
  }

  test("a plain run request mentions no preview", () => {
    expect(mentionsPreview("Führe den Workflow jetzt aus.")).toBe(false);
  });
});
