# cockpit-source-view-query-isolated-first-navigation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open the copied query on the first navigation after an isolated Engine restart.  
**Who:** Workspace knowledge curator  
**Given:** The candidate Engine, a valid session, one matching source and one nonmatching control, with preserved database and files.  
**When:** Prepare the actual installed search URL, restart the same Engine, and open the unchanged URL as the first navigation in a fresh authenticated context.  
**Read back through:** Cockpit Chromium and independent HTTP reads  
**Status:** automated · suite `launcher-cockpit-source-query-isolated`

**Then (acceptance criteria):**

1. Preserve the actual copied installation URL and restore the query and exact matching row on the first navigation, without reload.
2. Preserve identity and inventory across an Engine restart; separate preparation traffic from measurement traffic and capture the first view and all 429 responses.

Harness: [`qa/exploratory/cockpit-source-view-b/journey.mjs`](../../../qa/exploratory/cockpit-source-view-b/journey.mjs)
