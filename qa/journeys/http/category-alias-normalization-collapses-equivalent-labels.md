# category-alias-normalization-collapses-equivalent-labels

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Avoid duplicate aliases for equivalent Unicode spellings and letter case.  
**Who:** Catalog curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Save equivalent Unicode and case spellings alongside other aliases.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-qa14488-http-catalog`

**Then (acceptance criteria):**

1. Equivalent Unicode and case spellings remain a single saved alias while a distinct label remains separate.

Harness: [`qa/http-catalog/qa14488/journey.mjs`](../../../qa/http-catalog/qa14488/journey.mjs)
