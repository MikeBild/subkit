# workflow-required-omission-does-not-create-a-run

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refuse omitted required input before a run is recorded and recover by providing it.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Omit required input then supply the field.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Omitting a required field yields the admission reason and no execution. Supplying it creates and completes one run.

Harness: [`qa/exploratory/workflow-input-behavior/journey.mjs`](../../../qa/exploratory/workflow-input-behavior/journey.mjs)
