# task-standalone-workflow-approval-survives-one-of-two-task-grant-revocations

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gemeinsame Workflow-Freigabe nach dem Widerruf zweier Aufgabenberechtigungen prüfen  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Zwei Aufgaben für denselben Workflow im Cockpit einzeln erlauben und widerrufen. Den Workflow vor und nach dem ersten Widerruf ausführen. Nach dem letzten Widerruf erneut starten und den Bestand separat lesen.  
**Read back through:** Cockpit permission controls, HTTP workflow execution and independent admin readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The workflow authority created by the first task is reused by the second. Revoking the first task grant preserves standalone use of the same authority. Revoking the second ends that authority and refuses a further execution without creating a run.

Harness: [`qa/task-criterion/journey.mjs`](../../../qa/task-criterion/journey.mjs)
