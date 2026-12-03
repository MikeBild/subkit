# cockpit-continue-completed-task-run-as-workflow-draft

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Abgeschlossenen Aufgabenlauf in einen bearbeitbaren Workflow-Auftrag übergeben  
**Who:** Aufgabenmitglied und separater Prüfer  
**Given:** Zwei echte synthetische Task-Runs mit Offline-Modell. Grenze endet beim editierbaren Composer; kein Versand, keine Workflow-Generierung oder -Freigabe.  
**When:** Aufgabe starten und getrennt bestätigen. Aus Runs „Continue as a workflow“ öffnen, Composer-Text prüfen und ergänzen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `task-personas-handoff`

**Then (acceptance criteria):**

1. Der passende Auftrag erscheint als editierbarer Entwurf in neuer Chat-Ansicht. Ursprüngliche Aufgabe und Ergebnis bleiben erhalten.

Harness: [`qa/task-personas/journeys.mjs`](../../../qa/task-personas/journeys.mjs)
