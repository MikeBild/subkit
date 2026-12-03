# usage-discard-unsaved-model-price-and-reopen

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Discard an unsaved model price and reopen the editor  
**Who:** Workspace Usage operator  
**Given:** Isolated managed Linux, synthetic persisted ledger, signed release assets.  
**When:** Populate the price form, cancel, independently read the old rate, then reopen and explicitly save.  
**Read back through:** Cockpit and independent HTTP settings and Usage reads  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Cancel retains the independently persisted existing price. Reopening and explicitly saving sets the new rate and recalculates the report.

Harness: [`qa/usage-controls/journey.mjs`](../../../qa/usage-controls/journey.mjs)
