# workflow-readiness-schedule-evaluates-configured-environment

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Return the schedule review verdict for the configured environment.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Create a production schedule and read it as an independent account.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A saved schedule reports readiness for its configured production environment while an independent read retains that environment.

Harness: [`qa/exploratory/automation-readiness-contract/journey.mjs`](../../../qa/exploratory/automation-readiness-contract/journey.mjs)
