# task-planner-save-revised-completion-criterion

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Abschlusskriterium eines Aufgabenplans ändern  
**Who:** Task-Planer und menschlicher Prüfer  
**Given:** Manuelle Aufgaben in echtem Cockpit. Loopback-Modell liefert festes Ergebnis; API-Rücklesung prüft Produkthandlung, nicht Modellqualität.  
**When:** Manuellen Plan anlegen, vorhandenes Abschlusskriterium ändern und unabhängig neu lesen.  
**Read back through:** Cockpit und HTTP  
**Status:** automated · suite `task-personas`

**Then (acceptance criteria):**

1. Revision und strukturiertes Bewertungskriterium enthalten die gespeicherte Änderung, das ursprüngliche Ziel bleibt erhalten.

Harness: [`qa/task-personas/journeys.mjs`](../../../qa/task-personas/journeys.mjs)
