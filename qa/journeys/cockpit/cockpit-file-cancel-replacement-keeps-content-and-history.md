# cockpit-file-cancel-replacement-keeps-content-and-history

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Canceling a selected replacement leaves the current file bytes and revision list untouched.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Operate Cockpit file controls and verify content through an independent HTTP identity.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Canceling a selected replacement leaves the current file bytes and revision list untouched.

Harness: [`qa/exploratory/cockpit-file-preview/journey.mjs`](../../../qa/exploratory/cockpit-file-preview/journey.mjs)
