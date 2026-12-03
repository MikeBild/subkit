# cockpit-settings-help-opens-documentation-index-through-local-installation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open documentation from the Settings Help row and stay inside the current local Cockpit installation.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open documentation from the Settings Help row and stay inside the current local Cockpit installation.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-settings-navigation-b`

**Then (acceptance criteria):**

1. The Settings Help documentation action opens the real documentation index inside the same Cockpit installation.

Harness: [`qa/exploratory/cockpit-settings-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-settings-navigation-b/journey.mjs)
