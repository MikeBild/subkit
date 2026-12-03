# task-human-review-confirm-result

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aufgabenergebnis als separater Prüfer bestätigen  
**Who:** Task-Planer und menschlicher Prüfer  
**Given:** Manuelle Aufgaben in echtem Cockpit. Loopback-Modell liefert festes Ergebnis; API-Rücklesung prüft Produkthandlung, nicht Modellqualität.  
**When:** Manuellen Lauf starten, Ergebnis separat prüfen und im Cockpit bestätigen.  
**Read back through:** Cockpit und HTTP  
**Status:** automated · suite `task-personas`

**Then (acceptance criteria):**

1. Nur berechtigter Mensch bestätigt; Abschluss und Prüfer erscheinen in Status und Audit.

Harness: [`qa/task-personas/journeys.mjs`](../../../qa/task-personas/journeys.mjs)
