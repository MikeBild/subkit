export const KEEP_OFF_EVAL_PHRASES_DE: Readonly<Record<string, string>> = {
  "prod-send-workflow-prompt":
    'Danach: inspect, validate, dry_run_workflow mit input {"subject":"Test","text":"Test","html":"<p>Test</p>"} (Writes zurückgehalten), dann ausdrücklich freigegeben: save_workflow_draft. Nicht einschalten, kein run_workflow. Antworte nur mit Workflow-ID, Version, Probe-Run-Status je Schritt und den Befunden von automation_readiness.',
  "prod-version-six-prompt":
    'Danach: inspect, validate, diagnose. dry_run_workflow mit input {"lookback_hours":72} (Writes zurückgehalten). Behebe nur Befunde, die der Probe-Run oder die Diagnose zeigt. Bei grünem Probe-Run ausdrücklich freigegeben: save_workflow_draft als inaktiven Entwurf. Nicht einschalten, nicht anwenden, kein run_workflow, keine Abschlusskarte. Antworte nur mit Version, Probe-Run-Status je Schritt, Abweichungen und automation_readiness.',
  "de-inactive-draft-keep-off":
    "Bitte nur als inaktiven Entwurf ablegen und den Workflow nicht einschalten.",
  "de-not-yet-on": "Schalte ihn noch nicht ein, ich schaue mir die Version erst an.",
  "de-no-real-run": "Keinen Echtlauf bitte, nur die Änderung sichern.",
  "de-save-but-not-apply": "Version speichern, aber nicht anwenden.",
  "de-turn-on-now": "Schalte den Workflow jetzt ein.",
  "de-trial-run-status-question": "Wie war der Probe-Run-Status?",
  "run-with-negated-option-de": "Führe ihn jetzt aus, aber wende den Rabatt nicht an.",
  "turn-on-with-negated-setting-de": "Schalte ihn ein, aber schalte das Debugging nicht ein.",
  "no-production-run-de":
    "Bau den Bericht und mach einen Probe-Run, aber bitte nicht im Echtbetrieb starten.",
};
