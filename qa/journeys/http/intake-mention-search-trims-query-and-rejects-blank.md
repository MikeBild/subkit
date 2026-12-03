# intake-mention-search-trims-query-and-rejects-blank

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find the correct title with a padded search and reject a blank search without changing stored items.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Look up a padded title query and then submit a blank query.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A padded title query finds only the matching item. A blank query returns 400 bad_request, with both saved records still intact.

Harness: [`qa/exploratory/intake-mentions/journey.mjs`](../../../qa/exploratory/intake-mentions/journey.mjs)
