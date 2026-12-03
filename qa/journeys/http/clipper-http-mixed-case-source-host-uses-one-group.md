# clipper-http-mixed-case-source-host-uses-one-group

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Two distinct article paths from the same hostname are grouped consistently even when one URL uses upper-case host spelling.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Two distinct article paths from the same hostname are grouped consistently even when one URL uses upper-case host spelling.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-lifecycle/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-lifecycle/journey.mjs)
