# task-planner-discard-unsaved-edit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aufgabenänderung verwerfen  
**Who:** Task-Planer und menschlicher Prüfer  
**Given:** Manuelle Aufgaben in echtem Cockpit. Loopback-Modell liefert festes Ergebnis; API-Rücklesung prüft Produkthandlung, nicht Modellqualität.  
**When:** Bestehende Aufgabe bearbeiten, ungespeichert abbrechen und erneut öffnen.  
**Read back through:** Cockpit und HTTP  
**Status:** automated · suite `task-personas`

**Then (acceptance criteria):**

1. Kein Schreibzugriff; Inhalt und Revision bleiben unverändert.

Harness: [`qa/task-personas/journeys.mjs`](../../../qa/task-personas/journeys.mjs)
