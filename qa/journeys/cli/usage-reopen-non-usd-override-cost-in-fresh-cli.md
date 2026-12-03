# usage-reopen-non-usd-override-cost-in-fresh-cli

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen a EUR override report in a fresh CLI process  
**Who:** Workspace Usage operator  
**Given:** Isolated managed Linux, synthetic persisted ledger, signed release assets.  
**When:** Set the workspace currency to EUR, read back the effective setting, then query one override and one USD catalog model.  
**Read back through:** Signed Engine HTTP and CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. After setting EUR, the explicit model override costs 1.00 EUR. The USD catalog model is listed as unpriced rather than converted. Independent settings and a fresh CLI confirm the report.

Harness: [`qa/usage-series/journey.mjs`](../../../qa/usage-series/journey.mjs)
