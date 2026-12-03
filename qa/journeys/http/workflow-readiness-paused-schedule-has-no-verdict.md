# workflow-readiness-paused-schedule-has-no-verdict

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Suppress the readiness verdict on a paused schedule and restore it on resumption.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Pause and resume a schedule while reading its persisted state independently.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A paused schedule omits readiness. Resuming it reinstates the verdict for the same version and schedule ID.

Harness: [`qa/exploratory/automation-readiness-contract/journey.mjs`](../../../qa/exploratory/automation-readiness-contract/journey.mjs)
