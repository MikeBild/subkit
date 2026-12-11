# cockpit-source-view-query-link-opens-filtered-inventory-after-reload

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen the actual generated query URL and retain the filtered result.  
**Who:** Workspace knowledge curator  
**Given:** Managed Cloud with a signed Engine and isolated synthetic fixtures.  
**When:** Reopen the actual generated query URL and retain the filtered result.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-source-view-b`

**Then (acceptance criteria):**

1. The unchanged copied URL opens in a fresh authenticated browser context with the original query and exactly the matching source.
2. Reopen the actual generated query URL and retain the filtered result.

Harness: [`qa/exploratory/cockpit-source-view-b/journey.mjs`](../../../qa/exploratory/cockpit-source-view-b/journey.mjs)
