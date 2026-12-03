# cockpit-file-version-diff-shows-added-and-removed-lines

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The version comparison shows the original line as removed and the replacement line as added.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Operate Cockpit file controls and verify content through an independent HTTP identity.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The version comparison shows the original line as removed and the replacement line as added.

Harness: [`qa/exploratory/cockpit-file-preview/journey.mjs`](../../../qa/exploratory/cockpit-file-preview/journey.mjs)
