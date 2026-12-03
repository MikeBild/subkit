# cockpit-file-current-revision-sheet-does-not-offer-restore

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The current revision is labeled current and offers no restore action, unlike the older revision.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Operate Cockpit file controls and verify content through an independent HTTP identity.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The current revision is labeled current and offers no restore action, unlike the older revision.

Harness: [`qa/exploratory/cockpit-file-preview/journey.mjs`](../../../qa/exploratory/cockpit-file-preview/journey.mjs)
