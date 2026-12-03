# cockpit-settings-narrow-picker-opens-workspace-without-sidebar

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Switch settings area from the narrow-screen picker and reopen the correct workspace panel.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Switch settings area from the narrow-screen picker and reopen the correct workspace panel.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-settings-navigation-b`

**Then (acceptance criteria):**

1. Compact settings uses its area picker instead of the sidebar and opens the chosen Workspace area.

Harness: [`qa/exploratory/cockpit-settings-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-settings-navigation-b/journey.mjs)
