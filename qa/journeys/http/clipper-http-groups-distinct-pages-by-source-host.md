# clipper-http-groups-distinct-pages-by-source-host

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Different pages from one host remain separate inbox items with a shared source group, unlike a page from another host.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Different pages from one host remain separate inbox items with a shared source group, unlike a page from another host.

Harness: [`qa/exploratory/clipper-desktop-http-provenance-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-provenance-b/journey.mjs)
