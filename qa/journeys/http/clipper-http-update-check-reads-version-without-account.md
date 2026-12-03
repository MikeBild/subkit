# clipper-http-update-check-reads-version-without-account

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A fresh Clipper update check can read the running Engine version without an account or API key.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A fresh Clipper update check can read the running Engine version without an account or API key.

Harness: [`qa/exploratory/clipper-desktop-http-readback/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-readback/journey.mjs)
