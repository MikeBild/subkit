# usage-reconcile-workflow-and-workspace

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Workflow-Verbrauch mit gesamtem Workspace abgleichen  
**Who:** Nutzungsprüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Alpha auswählen und mit Gesamtansicht und Anbieterjournal abgleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `finance-operating`

**Then (acceptance criteria):**

1. Alpha enthält nur den eigenen Lauf, Gesamt enthält Alpha und Beta.

Harness: [`qa/finance/operating/journey.mjs`](../../../qa/finance/operating/journey.mjs)
