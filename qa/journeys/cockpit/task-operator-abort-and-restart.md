# task-operator-abort-and-restart

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aufgabenlauf abbrechen und neu starten  
**Who:** Task-Planer und menschlicher Prüfer  
**Given:** Manuelle Aufgaben in echtem Cockpit. Loopback-Modell liefert festes Ergebnis; API-Rücklesung prüft Produkthandlung, nicht Modellqualität.  
**When:** Aktiven Versuch stoppen und dieselbe Aufgabe erneut starten.  
**Read back through:** Cockpit und HTTP  
**Status:** automated · suite `task-personas`

**Then (acceptance criteria):**

1. Erster Versuch bleibt abgebrochen; ein neuer Versuch startet mit eigener Historie.

Harness: [`qa/task-personas/journeys.mjs`](../../../qa/task-personas/journeys.mjs)
