# cockpit-task-handoff-retains-selected-completed-run-context

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Genau den ausgewählten abgeschlossenen Aufgabenlauf an den Workflow-Chat übergeben  
**Who:** Aufgabenoperator und Prüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Beide abgeschlossenen Runs derselben Aufgabe einzeln öffnen, die Übergaben vergleichen und den älteren NORTH-Entwurf unverändert senden.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `task-personas-handoff`

**Then (acceptance criteria):**

1. Die Übergabe trägt den ausgewählten Lauf oder seine Quellunterhaltung. Nach Send bleibt der ältere NORTH-Kontext im gespeicherten Chat eindeutig.

Harness: [`qa/task-personas/journeys.mjs`](../../../qa/task-personas/journeys.mjs)
