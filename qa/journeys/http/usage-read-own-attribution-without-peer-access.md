# usage-read-own-attribution-without-peer-access

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read your own person costs with scoped Usage rights  
**Who:** Workspace Usage operator  
**Given:** Isolated managed Linux, synthetic persisted ledger, signed release assets.  
**When:** Use a stats:read role to open the same filtered report for self and a separate person.  
**Read back through:** Signed Engine HTTP, two identities  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A reader with stats:read can group its own person usage only. A second identity can read its own separate data. The restricted reader receives a documented forbidden response on the peer request.

Harness: [`qa/usage-controls/journey.mjs`](../../../qa/usage-controls/journey.mjs)
