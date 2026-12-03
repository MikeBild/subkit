# desktop-http-whitespace-text-stays-readable-as-original

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Leading tabs and surrounding nonbreaking spaces in a plain-text attachment remain intact in both the note and the original download.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Leading tabs and surrounding nonbreaking spaces in a plain-text attachment remain intact in both the note and the original download.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-readback/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-readback/journey.mjs)
