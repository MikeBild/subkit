# desktop-http-feedback-empty-diagnostic-block-is-omitted

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An empty diagnostic object creates no blank diagnostics heading and the feedback text remains readable.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty diagnostic object creates no blank diagnostics heading and the feedback text remains readable.

Harness: [`qa/exploratory/desktop-http-feedback-receipt-controls/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-receipt-controls/journey.mjs)
