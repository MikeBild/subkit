# task-owner-and-admin-cannot-double-start-open-task

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gleichzeitige Starts derselben Aufgabe auf einen Lauf begrenzen  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Als Inhaber und Admin dieselbe Aufgabe gleichzeitig manuell starten und die Historie und gespeicherte Unterhaltung abrufen.  
**Read back through:** Signed Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The owner and administrator dispatch the same task concurrently. One request starts a new run, the other is refused, and the sole run reaches review.

Harness: [`qa/task-ownership/journey.mjs`](../../../qa/task-ownership/journey.mjs)
