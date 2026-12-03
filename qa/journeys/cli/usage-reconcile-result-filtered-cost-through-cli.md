# usage-reconcile-result-filtered-cost-through-cli

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile the cost of provider errors across Usage queries  
**Who:** Workspace Usage administrator  
**Given:** Isolated managed Linux Engine and CLI, synthetic persisted metering only.  
**When:** Filter the Usage report by provider error, compare it with the success-only and unfiltered reports, and independently select the error-only fixture model in the CLI.  
**Read back through:** Signed Linux CLI and HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. HTTP result=error selects only the persisted error cost. CLI selection of the model exclusive to that error reconciles to the same numbers.

Harness: [`qa/usage-query/journey.mjs`](../../../qa/usage-query/journey.mjs)
