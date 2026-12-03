# asana-select-workspace-project-and-task

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Richtige Asana-Aufgabe unter gleich benannten Projekten öffnen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Über einen explizit gebundenen Connector Workspace, Projekt und Aufgabe anhand konkreter IDs auswählen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `asana-recipes`

**Then (acceptance criteria):**

1. West-Aufgabe 402 aus Projekt 202 stimmt mit unabhängigem Empfänger überein.

Harness: [`qa/exploratory/recipes-asana/journey.mjs`](../../../qa/exploratory/recipes-asana/journey.mjs)
