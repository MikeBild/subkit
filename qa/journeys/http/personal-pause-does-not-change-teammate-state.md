# personal-pause-does-not-change-teammate-state

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep two members’ notification pauses independent, including when one resumes.  
**Who:** Workspace member  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Pause two accounts and resume only the first.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Two personal pauses are independent. Resuming the first leaves the second account paused.

Harness: [`qa/exploratory/personal-pause-contract/journey.mjs`](../../../qa/exploratory/personal-pause-contract/journey.mjs)
