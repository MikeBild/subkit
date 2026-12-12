# desktop-http-mention-finds-literal-punctuation

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An encoded title substring with a plus sign and Unicode matches only the exact note title, case-insensitively.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Run positive and negative HTTP requests and independently read the intake records.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-intake-capture-search`

**Then (acceptance criteria):**

1. An encoded title substring with a plus sign and Unicode matches only the exact note title, case-insensitively.

Harness: [`qa/exploratory/http-intake-capture-search/journey.mjs`](../../../qa/exploratory/http-intake-capture-search/journey.mjs)
