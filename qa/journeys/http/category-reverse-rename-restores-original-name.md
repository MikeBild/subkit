# category-reverse-rename-restores-original-name

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Undo a rename into its former name without duplicating a member.  
**Who:** Catalog curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Rename a category and rename it back into its original name.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A rename can be reversed into its former name, keeping the original member ID without a duplicate.

Harness: [`qa/exploratory/category-edit-recovery/journey.mjs`](../../../qa/exploratory/category-edit-recovery/journey.mjs)
