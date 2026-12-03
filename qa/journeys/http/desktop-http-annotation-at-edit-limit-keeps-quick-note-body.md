# desktop-http-annotation-at-edit-limit-keeps-quick-note-body

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Saving a 20000-character annotation on a quick note preserves both the working and original body.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Saving a 20000-character annotation on a quick note preserves both the working and original body.

Harness: [`qa/exploratory/clipper-desktop-http-readback/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-readback/journey.mjs)
