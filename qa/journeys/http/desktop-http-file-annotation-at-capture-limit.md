# desktop-http-file-annotation-at-capture-limit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The attachment endpoint stores a 20000-character annotation without appending it to the original file text.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The attachment endpoint stores a 20000-character annotation without appending it to the original file text.

Harness: [`qa/exploratory/clipper-desktop-http-attachment-details/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-attachment-details/journey.mjs)
