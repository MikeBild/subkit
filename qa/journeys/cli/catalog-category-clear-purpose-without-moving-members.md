# catalog-category-clear-purpose-without-moving-members

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clear a manually entered category purpose without moving its catalog members.  
**Who:** Catalog curator  
**Given:** Signed runner-selected current-main Engine and CLI, isolated PostgreSQL and object storage, synthetic writer and separate reader.  
**When:** Save a manual Unicode purpose and an alias, clear the purpose and read the category and item from a separate account.  
**Read back through:** HTTP + CLI  
**Status:** automated · suite `launcher-qa3-2`

**Then (acceptance criteria):**

1. Saving a null purpose without preserving the old one clears the manual purpose but keeps aliases and category members.

Harness: [`qa/cli/catalog-audit/journey.mjs`](../../../qa/cli/catalog-audit/journey.mjs)
