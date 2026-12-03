# task-planner-recovers-from-concurrent-edit-without-overwriting-criterion

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aufgabenkriterium nach konkurrierender Änderung sicher speichern  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Admin-Änderung zwischen Laden und Speichern auslösen. Konflikt lesen, neu laden und erneut speichern.  
**Read back through:** Signed Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A stale full-definition save returns 409 and preserves the other editor’s criterion and revision. Reloading allows the owner to save the revised criterion with a new revision.

Harness: [`qa/task-ownership/journey.mjs`](../../../qa/task-ownership/journey.mjs)
