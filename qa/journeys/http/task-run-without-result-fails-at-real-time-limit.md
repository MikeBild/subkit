# task-run-without-result-fails-at-real-time-limit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Erreichtes Aufgaben-Zeitlimit ohne Ergebnis erkennen  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Einen Lauf ohne Ergebnis bis zur realen Fünf-Minuten-Frist beobachten und das Ende mit Admin-Zugang zurücklesen.  
**Read back through:** Signed Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A no-progress run with no result and spare rounds expires at its actual five-minute deadline. A separate operator sees a failed run with deadline_exceeded.

Harness: [`qa/task-ownership/journey.mjs`](../../../qa/task-ownership/journey.mjs)
