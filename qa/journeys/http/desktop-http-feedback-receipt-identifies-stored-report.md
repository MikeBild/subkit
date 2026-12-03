# desktop-http-feedback-receipt-identifies-stored-report

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The feedback receipt links to the exact stored inbox item and that item includes the same report ID.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The feedback receipt links to the exact stored inbox item and that item includes the same report ID.

Harness: [`qa/exploratory/desktop-http-feedback-readback/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-readback/journey.mjs)
