# cockpit-guide-narrow-layout-expands-section-navigation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** On a narrow screen the inline table of contents expands and collapses, restoring usable section links.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit documentation controls and verify the rendered state.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-accessibility`

**Then (acceptance criteria):**

1. On a narrow screen the inline table of contents expands and collapses, restoring usable section links.

Harness: [`qa/exploratory/cockpit-guide-accessibility/journey.mjs`](../../../qa/exploratory/cockpit-guide-accessibility/journey.mjs)
