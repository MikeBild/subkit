# files-search-by-category-only

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find a file using a term present only in its assigned category.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Assign a category that appears in neither filename and search for the category term.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A category term in neither filename selects only the independently classified file.

Harness: [`qa/exploratory/file-catalog-fields/journey.mjs`](../../../qa/exploratory/file-catalog-fields/journey.mjs)
