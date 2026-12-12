# clipper-http-invalid-default-preserves-preference

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An invalid default category replacement is rejected. The next capture still uses the valid saved default.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Submit a valid baseline and an invalid update, then independently read the saved intake record.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-intake-validation`

**Then (acceptance criteria):**

1. An invalid default category replacement is rejected. The next capture still uses the valid saved default.

Harness: [`qa/exploratory/http-intake-validation/journey.mjs`](../../../qa/exploratory/http-intake-validation/journey.mjs)
