# workflow-readiness-names-dynamic-step-and-repair

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Identify the non-reviewable step and its repair guidance on save.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Save dynamic and fixed request definitions and reopen the first in the signed CLI.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Saving a dynamic outgoing step reports repair_required with the named issue and instruction, while a fixed request is eligible.

Harness: [`qa/exploratory/automation-readiness-contract/journey.mjs`](../../../qa/exploratory/automation-readiness-contract/journey.mjs)
