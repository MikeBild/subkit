# intake-mention-lookup-ignores-body-only-matches

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Search for a term present in one title and in a different item's body, then verify the title match is the only result.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Look up a term in one title and present only in the body of a different note.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A mention lookup returns the title match and excludes a separate item that contains the same term only in its body.

Harness: [`qa/exploratory/intake-body-boundaries/journey.mjs`](../../../qa/exploratory/intake-body-boundaries/journey.mjs)
