# workflow-declared-input-contract-overrides-inference

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Discover author-declared fields even when the step would infer a different set.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Give two workflows the same step, add a declared optional annotation to one, and reopen both schemas.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The declared required and optional fields remain discoverable even when the step references only one of them.

Harness: [`qa/exploratory/workflow-input-precedence/journey.mjs`](../../../qa/exploratory/workflow-input-precedence/journey.mjs)
