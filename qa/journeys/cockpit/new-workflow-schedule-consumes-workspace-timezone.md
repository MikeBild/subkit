# new-workflow-schedule-consumes-workspace-timezone

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Neuen Workflow-Zeitplan in der Workspace-Zeitzone speichern  
**Who:** Workspace-Administrator und Mitglieder  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Admin und neues Mitglied planen jeweils einen eigenen Workflow und lesen beide gespeicherten Zeitpläne zurück.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `workspace-preferences`

**Then (acceptance criteria):**

1. Vorschau und gespeicherte Wiederholung verwenden America/Los_Angeles aus dem Workspace.

Harness: [`qa/exploratory/workspace-preferences/journey.mjs`](../../../qa/exploratory/workspace-preferences/journey.mjs)
