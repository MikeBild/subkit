# desktop-http-markdown-attachment-size-is-reported-in-bytes

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The attachment badge counts encoded bytes rather than Markdown characters for Unicode content.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The attachment badge counts encoded bytes rather than Markdown characters for Unicode content.

Harness: [`qa/exploratory/clipper-desktop-http-review-boundaries/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-review-boundaries/journey.mjs)
