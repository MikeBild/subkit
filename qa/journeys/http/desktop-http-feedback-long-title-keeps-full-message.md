# desktop-http-feedback-long-title-keeps-full-message

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Long first lines are abbreviated for the inbox title without truncating the stored feedback text.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Long first lines are abbreviated for the inbox title without truncating the stored feedback text.

Harness: [`qa/exploratory/desktop-http-feedback-readback/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-readback/journey.mjs)
