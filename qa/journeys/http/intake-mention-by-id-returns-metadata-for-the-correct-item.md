# intake-mention-by-id-returns-metadata-for-the-correct-item

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Resolve an exact ID among identically titled items and return the documented metadata representation.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Assign the same display title to two entries and look up the second ID.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An exact item ID returns only the corresponding metadata row, even if another item has the same title.

Harness: [`qa/exploratory/intake-mentions/journey.mjs`](../../../qa/exploratory/intake-mentions/journey.mjs)
