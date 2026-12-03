# desktop-http-feedback-without-attachments-does-not-create-files

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Submitting only feedback text does not create any file or attachment section.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Submitting only feedback text does not create any file or attachment section.

Harness: [`qa/exploratory/desktop-http-feedback-receipt-controls/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-receipt-controls/journey.mjs)
