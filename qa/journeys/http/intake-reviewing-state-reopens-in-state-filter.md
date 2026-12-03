# intake-reviewing-state-reopens-in-state-filter

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Move one collected item into reviewing and verify that the state filter selects exactly that item.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Move one item into reviewing and reread the filtered list and both records.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An item moved into reviewing appears in the reviewing list, while its untouched collected sibling does not.

Harness: [`qa/exploratory/intake-review-inputs/journey.mjs`](../../../qa/exploratory/intake-review-inputs/journey.mjs)
