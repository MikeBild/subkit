# cockpit-inbox-reset-kind-filter-restores-entries

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Choosing All after Support restores the complete Inbox membership without editing an item.  
**Who:** Inbox curator  
**Given:** Four entries in the mounted Inbox, one Support item and three Collected items, plus an independent HTTP reader.  
**When:** Select Support, then All.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-inbox-controls-b`

**Then (acceptance criteria):**

1. Choosing All after Support restores the complete Inbox membership without editing an item.

Harness: [`qa/exploratory/cockpit-inbox-controls-b/journey.mjs`](../../../qa/exploratory/cockpit-inbox-controls-b/journey.mjs)
