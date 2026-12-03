# personal-pause-rejects-past-deadline-without-clearing-pause

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a past deadline without clearing the existing active pause.  
**Who:** Workspace member  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Request a past end after storing an active pause.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An end time in the past returns pause_in_past, preserving the prior active pause.

Harness: [`qa/exploratory/personal-pause-contract/journey.mjs`](../../../qa/exploratory/personal-pause-contract/journey.mjs)
