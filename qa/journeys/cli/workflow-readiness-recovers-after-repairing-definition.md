# workflow-readiness-recovers-after-repairing-definition

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save an eligible revision after fixing an ineligible definition and tie the verdict to the new version.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Replace the unreviewable definition with a fixed request and reopen the saved version in the CLI.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Fixing a dynamic step makes the saved successor eligible and associates the verdict with the successor version.

Harness: [`qa/exploratory/automation-readiness-contract/journey.mjs`](../../../qa/exploratory/automation-readiness-contract/journey.mjs)
