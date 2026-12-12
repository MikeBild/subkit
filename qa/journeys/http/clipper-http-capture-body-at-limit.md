# clipper-http-capture-body-at-limit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A 2,000,000-character capture body survives storage. One more character is rejected without creating a clip.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Run positive and negative HTTP requests and independently read the intake records.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-clips-and-notes`

**Then (acceptance criteria):**

1. A 2,000,000-character capture body survives storage. One more character is rejected without creating a clip.

Harness: [`qa/exploratory/http-clips-and-notes/journey.mjs`](../../../qa/exploratory/http-clips-and-notes/journey.mjs)
