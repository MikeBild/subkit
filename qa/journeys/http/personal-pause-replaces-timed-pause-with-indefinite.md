# personal-pause-replaces-timed-pause-with-indefinite

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Replace the timer with an indefinite pause across independent clients.  
**Who:** Workspace member  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Save a timed pause and replace it with until-resumed, then read through an independent installation session.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Replacing a timed pause with an indefinite pause removes the old deadline across independent clients.

Harness: [`qa/exploratory/personal-pause-contract/journey.mjs`](../../../qa/exploratory/personal-pause-contract/journey.mjs)
