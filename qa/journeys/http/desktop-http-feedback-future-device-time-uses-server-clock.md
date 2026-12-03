# desktop-http-feedback-future-device-time-uses-server-clock

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A future-dated feedback report is stored with the server capture time, not the future device time.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A future-dated feedback report is stored with the server capture time, not the future device time.

Harness: [`qa/exploratory/desktop-http-feedback-receipt-controls/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-receipt-controls/journey.mjs)
