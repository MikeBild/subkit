# clipper-http-capture-title-max-length

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A 1000-character Unicode title is saved exactly. A 1001-character title is rejected without creating another clip.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Run positive and negative HTTP requests and independently read the intake records.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-intake-title-and-delete`

**Then (acceptance criteria):**

1. A 1000-character Unicode title is saved exactly. A 1001-character title is rejected without creating another clip.

Harness: [`qa/exploratory/http-intake-title-and-delete/journey.mjs`](../../../qa/exploratory/http-intake-title-and-delete/journey.mjs)
