# task-reviewer-permit-held-business-write

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Angehaltenen Task-Schreibvorgang einmal ausführen  
**Who:** Task-Eigentümer und Freigabeprüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Gebundene Aktion im Test-Task vorbereiten und als separater Prüfer einmal erlauben. Die Execution und den Empfänger unabhängig lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `task-personas-handoff`

**Then (acceptance criteria):**

1. Nach „Allow once“ erreicht genau eine Zustellung des freigegebenen Inhalts den kontrollierten Empfänger.

Harness: [`qa/task-personas/journeys.mjs`](../../../qa/task-personas/journeys.mjs)
