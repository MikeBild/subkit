# intake-list-intersects-category-and-origin

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Combine category and origin filters without returning items that match only one.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Compare separate category and origin filters to a combined filter.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-intake-query`

**Then (acceptance criteria):**

1. A combined query returns exactly the entries that satisfy both category and origin.

Harness: [`qa/exploratory/intake-query/journey.mjs`](../../../qa/exploratory/intake-query/journey.mjs)
