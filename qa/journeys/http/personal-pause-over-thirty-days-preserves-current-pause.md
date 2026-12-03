# personal-pause-over-thirty-days-preserves-current-pause

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a pause beyond thirty days without overwriting the current pause.  
**Who:** Workspace member  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Save an allowed end and request one beyond thirty days.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A pause within thirty days is saved. A later request beyond thirty days returns pause_too_long and leaves it unchanged.

Harness: [`qa/exploratory/personal-pause-contract/journey.mjs`](../../../qa/exploratory/personal-pause-contract/journey.mjs)
