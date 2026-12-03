# branding-stale-editor-protects-newer-revision

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Neuere Branding-Änderung bei veraltetem Editor schützen  
**Who:** Workspace-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Alten Editor nach konkurrierender Änderung speichern und über Reload erholen.  
**Read back through:** Cockpit, CLI und HTTP  
**Status:** automated · suite `branding`

**Then (acceptance criteria):**

1. Konflikt schützt neueren Stand; Reload zeigt den aktuellen Wert.

Harness: [`qa/exploratory/branding/journey.mjs`](../../../qa/exploratory/branding/journey.mjs)
