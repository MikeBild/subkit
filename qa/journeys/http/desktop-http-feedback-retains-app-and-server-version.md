# desktop-http-feedback-retains-app-and-server-version

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** When the Desktop client supplies distinct app and server versions, they appear under the right diagnostic labels.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. When the Desktop client supplies distinct app and server versions, they appear under the right diagnostic labels.

Harness: [`qa/exploratory/desktop-http-feedback-receipt-controls/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-receipt-controls/journey.mjs)
