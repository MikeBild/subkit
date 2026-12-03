# workflow-authority-preview-suggests-finite-approval-limits

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Provide finite default limits during the read-only effect review.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Review an eligible version using the independently read CLI version ID.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A read-only review of an eligible version proposes a finite run limit and ordered validity dates.

Harness: [`qa/exploratory/automation-readiness-contract/journey.mjs`](../../../qa/exploratory/automation-readiness-contract/journey.mjs)
