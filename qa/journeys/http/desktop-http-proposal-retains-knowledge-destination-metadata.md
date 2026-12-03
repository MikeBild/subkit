# desktop-http-proposal-retains-knowledge-destination-metadata

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopening a desktop proposal retains the selected knowledge destination name, category and tags separately from its review title.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Reopening a desktop proposal retains the selected knowledge destination name, category and tags separately from its review title.

Harness: [`qa/exploratory/clipper-desktop-http-proposal-review/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-proposal-review/journey.mjs)
