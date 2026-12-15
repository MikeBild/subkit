# desktop-http-delete-discards-only

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Permanent deletion refuses a collected note, then removes it after discard while leaving the other note intact.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Run positive and negative HTTP requests and independently read the intake records.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-intake-title-and-delete`

**Then (acceptance criteria):**

1. Permanent deletion refuses a collected note, then removes it after discard while leaving the other note intact.

Harness: [`qa/exploratory/http-intake-title-and-delete/journey.mjs`](../../../qa/exploratory/http-intake-title-and-delete/journey.mjs)
