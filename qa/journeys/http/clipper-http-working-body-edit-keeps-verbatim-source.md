# clipper-http-working-body-edit-keeps-verbatim-source

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Editing the working text does not rewrite the clip’s original source text.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Editing the working text does not rewrite the clip’s original source text.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-readback/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-readback/journey.mjs)
