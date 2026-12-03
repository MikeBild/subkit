# personal-pause-deadline-expires-without-explicit-resume

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** End a short timed pause automatically, without a resume request.  
**Who:** Workspace member  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Start a short timed pause and observe it on either side of its deadline.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A timed pause is active before its deadline and ends on its own after the deadline.

Harness: [`qa/exploratory/personal-pause-contract/journey.mjs`](../../../qa/exploratory/personal-pause-contract/journey.mjs)
