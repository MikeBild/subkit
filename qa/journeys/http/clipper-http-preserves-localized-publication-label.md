# clipper-http-preserves-localized-publication-label

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A localized source publication label survives collection unchanged, rather than being reinterpreted as an Engine timestamp.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A localized source publication label survives collection unchanged, rather than being reinterpreted as an Engine timestamp.

Harness: [`qa/exploratory/clipper-desktop-http-attachment-details/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-attachment-details/journey.mjs)
