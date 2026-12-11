# cockpit-inbox-kind-groups-preserve-membership

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Grouping by Kind separates Support and Collected entries. Removing grouping preserves all entries.  
**Who:** Inbox curator  
**Given:** Four entries in the mounted Inbox, one Support item and three Collected items, plus an independent HTTP reader.  
**When:** Select Kind, inspect both groups, then select None.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-inbox-controls-b`

**Then (acceptance criteria):**

1. Grouping by Kind separates Support and Collected entries. Removing grouping preserves all entries.

Harness: [`qa/exploratory/cockpit-inbox-controls-b/journey.mjs`](../../../qa/exploratory/cockpit-inbox-controls-b/journey.mjs)
