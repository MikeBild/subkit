# cockpit-guide-localized-screenshot-uses-german-asset

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The German introduction shows the German illustration and German alt description, not the English asset.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit documentation controls and verify the rendered state.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-accessibility`

**Then (acceptance criteria):**

1. The German introduction shows the German illustration and German alt description, not the English asset.

Harness: [`qa/exploratory/cockpit-guide-accessibility/journey.mjs`](../../../qa/exploratory/cockpit-guide-accessibility/journey.mjs)
