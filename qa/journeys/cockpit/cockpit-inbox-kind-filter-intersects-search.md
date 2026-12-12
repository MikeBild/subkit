# cockpit-inbox-kind-filter-intersects-search

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collected and a search together exclude the matching Support item and nonmatching collected items.  
**Who:** Inbox curator  
**Given:** Four entries in the mounted Inbox, one Support item and three Collected items, plus an independent HTTP reader.  
**When:** Search for station and select Collected.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-inbox-controls-b`

**Then (acceptance criteria):**

1. Collected and a search together exclude the matching Support item and nonmatching collected items.

Harness: [`qa/exploratory/cockpit-inbox-controls-b/journey.mjs`](../../../qa/exploratory/cockpit-inbox-controls-b/journey.mjs)
