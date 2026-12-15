# clipper-http-capture-time-preserves-original

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Capture time remains in the immutable original when the clip title is edited later.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Run positive and negative HTTP requests and independently read the intake records.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-intake-capture-search`

**Then (acceptance criteria):**

1. Capture time remains in the immutable original when the clip title is edited later.

Harness: [`qa/exploratory/http-intake-capture-search/journey.mjs`](../../../qa/exploratory/http-intake-capture-search/journey.mjs)
