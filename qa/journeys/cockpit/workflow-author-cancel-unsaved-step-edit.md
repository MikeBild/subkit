# workflow-author-cancel-unsaved-step-edit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ungespeicherten Workflow-Schritt verwerfen  
**Who:** Workflow-Autor  
**Given:** Lokale Transformationen, Vorschau mit zurückgehaltenen Writes, keine externen Connectoren.  
**When:** Schritt ändern, Bearbeitung abbrechen, Entwurf erneut öffnen.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** automated · suite `workflow-authoring`

**Then (acceptance criteria):**

1. Version und gespeicherte Definition bleiben unverändert.

Harness: [`qa/workflow-authoring/journey.mjs`](../../../qa/workflow-authoring/journey.mjs)
