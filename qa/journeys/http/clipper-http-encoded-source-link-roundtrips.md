# clipper-http-encoded-source-link-roundtrips

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The stored clip and mention both return the exact encoded source address for reopening.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Run positive and negative HTTP requests and independently read the intake records.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-source-and-restore`

**Then (acceptance criteria):**

1. The stored clip and mention both return the exact encoded source address for reopening.

Harness: [`qa/exploratory/http-source-and-restore/journey.mjs`](../../../qa/exploratory/http-source-and-restore/journey.mjs)
