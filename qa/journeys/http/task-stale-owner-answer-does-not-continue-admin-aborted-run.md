# task-stale-owner-answer-does-not-continue-admin-aborted-run

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Abgebrochenen Lauf gegen verspätete Antwort absichern  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Eine abgeschickte Antwort im Browser kurz zurückhalten. Den Lauf als Admin abbrechen und die Antwort freigeben.  
**Read back through:** Signed Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An administrator stops a run before the owner’s already submitted browser answer reaches the server. The original run remains aborted and no checkpoint is delivered.

Harness: [`qa/exploratory/task-pending-decision/journey.mjs`](../../../qa/exploratory/task-pending-decision/journey.mjs)
