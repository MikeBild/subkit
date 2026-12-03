# category-last-member-removal-invalidates-edit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a category edit after its last object has been removed.  
**Who:** Catalog curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Move the last member out after a successful metadata update and submit a subsequent edit.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An edit for a category whose last object moved out is refused with 409 conflict and does not recreate the empty category.

Harness: [`qa/exploratory/category-edit-recovery/journey.mjs`](../../../qa/exploratory/category-edit-recovery/journey.mjs)
