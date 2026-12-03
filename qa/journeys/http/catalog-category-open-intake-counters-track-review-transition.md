# catalog-category-open-intake-counters-track-review-transition

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Track collected and reviewing counters after moving one inbox item into review.  
**Who:** Catalog curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Move one of two inbox items into review and reopen each item using the independent reader.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Advancing one of two inbox items into review changes the category counters from two collected to one collected and one reviewing without changing total inventory.

Harness: [`qa/exploratory/category-counters/journey.mjs`](../../../qa/exploratory/category-counters/journey.mjs)
