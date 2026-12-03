# asana-assign-selected-task-to-correct-identity

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ausgewählte Aufgabe der richtigen gleichnamigen Person zuweisen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Person per E-Mail und ID auflösen, begrenzte Zuweisung freigeben und beide Aufgaben zurücklesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `asana-recipes`

**Then (acceptance criteria):**

1. Nur West 402 wird der Person 302 zugewiesen.

Harness: [`qa/exploratory/recipes-asana/journey.mjs`](../../../qa/exploratory/recipes-asana/journey.mjs)
