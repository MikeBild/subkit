# usage-reconcile-dst-local-days-in-terminal-and-http

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile local-day Usage across the New York clock change  
**Who:** Workspace Usage operator  
**Given:** Isolated managed Linux, synthetic persisted ledger, signed release assets.  
**When:** Read four boundary calls surrounding the 25-hour day using New York local days and UTC.  
**Read back through:** Signed Engine HTTP and CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. New York local-day buckets around the fall clock change contain one boundary call on each adjacent day and two calls within the 25-hour day. The UTC control groups the same four rows differently.

Harness: [`qa/usage-series/journey.mjs`](../../../qa/usage-series/journey.mjs)
