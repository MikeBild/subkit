# catalog-category-clear-purpose-without-moving-members

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clear a manually entered category purpose without moving its catalog members.  
**Who:** Catalog curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Save a manual Unicode purpose and an alias, clear the purpose and read the category and item from a separate account.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Saving a null purpose without preserving the old one clears the manual purpose but keeps aliases and category members.

Harness: [`qa/exploratory/category-metadata-boundaries/journey.mjs`](../../../qa/exploratory/category-metadata-boundaries/journey.mjs)
