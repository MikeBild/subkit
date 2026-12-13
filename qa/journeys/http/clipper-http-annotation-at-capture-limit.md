# clipper-http-annotation-at-capture-limit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A maximum-length clip annotation stays separate from the captured body, and an oversized annotation is rejected.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Run positive and negative HTTP requests and independently read the intake records.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-clip-note-controls`

**Then (acceptance criteria):**

1. A maximum-length clip annotation stays separate from the captured body, and an oversized annotation is rejected.

Harness: [`qa/exploratory/http-clip-note-controls/journey.mjs`](../../../qa/exploratory/http-clip-note-controls/journey.mjs)
