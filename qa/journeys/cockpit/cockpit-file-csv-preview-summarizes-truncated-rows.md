# cockpit-file-csv-preview-summarizes-truncated-rows

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A CSV preview uses its header, shows the first 20 data rows and reports the full 25-row count.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Operate Cockpit file controls and verify content through an independent HTTP identity.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A CSV preview uses its header, shows the first 20 data rows and reports the full 25-row count.

Harness: [`qa/exploratory/cockpit-file-preview/journey.mjs`](../../../qa/exploratory/cockpit-file-preview/journey.mjs)
