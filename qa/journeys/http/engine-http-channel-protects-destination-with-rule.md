# engine-http-channel-protects-destination-with-rule

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A referenced destination cannot be removed  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-qa14508-http-notifications`

**Then (acceptance criteria):**

1. A referenced destination cannot be removed; once its rule is removed the destination can be deleted.

Harness: [`qa/http-notifications/qa14508/cases.mjs`](../../../qa/http-notifications/qa14508/cases.mjs)
