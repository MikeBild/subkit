# task-once-resume-after-due-retains-standing-grant

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pausierten einmaligen Aufgabentermin mit bestehender Freigabe nachholen  
**Who:** Mitglied  
**Given:** Einmalige Termine im echten Scheduler, synthetisches Offline-Modell und unabhängiges HTTP-Readback. Zeitangaben in MEZ.  
**When:** Freigegebene Aufgabe vor Fälligkeit pausieren, nach Fälligkeit fortsetzen und Termin, Lauf und Freigabe unabhängig prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Während der Pause gibt es keinen Lauf. Nach Fortsetzen startet der ursprüngliche Termin einmal automatisch mit derselben gültigen Dauerfreigabe.

Harness: [`qa/exploratory/task-scheduled-resume/journey.mjs`](../../../qa/exploratory/task-scheduled-resume/journey.mjs)
