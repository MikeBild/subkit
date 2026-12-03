# workflow-author-persist-branch-and-preview-both-paths

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Bedingte Workflow-Verzweigung speichern und prüfen  
**Who:** Workflow-Autor  
**Given:** Lokale Transformationen, Vorschau mit zurückgehaltenen Writes, keine externen Connectoren.  
**When:** Schritte im Cockpit bauen, Reihenfolge lesen und je einen Vorschauinput pro Zweig testen.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** automated · suite `workflow-authoring`

**Then (acceptance criteria):**

1. Gespeicherte Reihenfolge und Bedingung bleiben sichtbar; nur der jeweilige Zweig läuft.

Harness: [`qa/workflow-authoring/journey.mjs`](../../../qa/workflow-authoring/journey.mjs)
