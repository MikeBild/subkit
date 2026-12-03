# desktop-http-discard-keeps-file-attachment-readable

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Discarding a collected file moves its inbox state without deleting or changing the original attachment.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Discarding a collected file moves its inbox state without deleting or changing the original attachment.

Harness: [`qa/exploratory/clipper-desktop-http-attachment-details/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-attachment-details/journey.mjs)
