# task-owner-pauses-before-manual-start-and-resumes

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Manuellen Aufgabenstart per Pause verhindern und wieder freigeben  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Aufgabe pausieren, Start versuchen, Historie separat prüfen und die fortgesetzte Aufgabe manuell starten.  
**Read back through:** Signed Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A paused task refuses manual start and records no run. After resume the new run gives the administrator an independently readable result for review.

Harness: [`qa/task-ownership/journey.mjs`](../../../qa/task-ownership/journey.mjs)
