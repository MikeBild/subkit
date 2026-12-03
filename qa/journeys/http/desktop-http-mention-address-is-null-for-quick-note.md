# desktop-http-mention-address-is-null-for-quick-note

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Quick-note references have a null source address, unlike clipped-page references.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Quick-note references have a null source address, unlike clipped-page references.

Harness: [`qa/exploratory/clipper-desktop-http-readback/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-readback/journey.mjs)
