# desktop-http-feedback-attachment-count-over-limit-is-atomic

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Submitting four attachments instead of at most three refuses the report before any attachment or intake item is persisted.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Submitting four attachments instead of at most three refuses the report before any attachment or intake item is persisted.

Harness: [`qa/exploratory/desktop-http-feedback-receipt-controls/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-receipt-controls/journey.mjs)
