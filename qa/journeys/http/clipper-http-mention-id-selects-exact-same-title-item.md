# clipper-http-mention-id-selects-exact-same-title-item

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An exact-ID mention request disambiguates two source captures that share the same display title.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An exact-ID mention request disambiguates two source captures that share the same display title.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-readback/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-readback/journey.mjs)
