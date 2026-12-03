# scheduler-review-and-confirm-authority-renewal-before-expiry

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zeitplan-Freigabe vor Ablauf bewusst erneuern  
**Who:** Zeitplan-Operator  
**Given:** Reale Uhr und Scheduler des signierten Linux-Release. Isolierter Workflow mit synthetischer Ausgabe; keine externen Connectoren.  
**When:** Renew öffnen, abbrechen, ursprüngliche Freigabe lesen und anschließend mit sechs maximalen Läufen bestätigen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Abbruch erhält die bisherige Freigabe. Bestätigung erzeugt eine neue Autorität für dieselbe Workflow-Version mit sechs Läufen.

Harness: [`qa/schedule-calendar/journey.mjs`](../../../qa/schedule-calendar/journey.mjs)
