# package-export-empty-category-does-not-fall-back-to-all

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep export empty for an unpopulated requested category.  
**Who:** Package operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Export an empty category alongside a populated control.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Explicitly exporting an unpopulated category produces a package with no items, while a populated control exports its workflow.

Harness: [`qa/exploratory/package-metadata-contract/journey.mjs`](../../../qa/exploratory/package-metadata-contract/journey.mjs)
