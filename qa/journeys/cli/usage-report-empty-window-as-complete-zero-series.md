# usage-report-empty-window-as-complete-zero-series

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read a full zero series for an empty Usage window  
**Who:** Workspace Usage operator  
**Given:** Isolated managed Linux, synthetic persisted ledger, signed release assets.  
**When:** Read a three-day blank interval through default and sparse HTTP modes and the CLI.  
**Read back through:** Signed Engine HTTP and CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty three-day window returns one group with three ordered zero days. The sparse request omits empty days, and an adjacent populated window remains visible.

Harness: [`qa/usage-series/journey.mjs`](../../../qa/usage-series/journey.mjs)
