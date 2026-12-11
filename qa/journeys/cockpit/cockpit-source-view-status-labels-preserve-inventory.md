# cockpit-source-view-status-labels-preserve-inventory

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read active and inactive source labels while retaining the complete Sources inventory.  
**Who:** Workspace knowledge curator  
**Given:** Managed Cloud with a signed Engine and isolated synthetic fixtures.  
**When:** Deactivate one source, open Sources, restore it, and reopen the collection.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-source-view-b`

**Then (acceptance criteria):**

1. Read active and inactive source labels while retaining the complete Sources inventory.

Harness: [`qa/exploratory/cockpit-source-view-b/journey.mjs`](../../../qa/exploratory/cockpit-source-view-b/journey.mjs)
