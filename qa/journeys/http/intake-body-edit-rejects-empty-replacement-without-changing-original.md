# intake-body-edit-rejects-empty-replacement-without-changing-original

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save a body edit, then reject an empty replacement and keep the edited body and immutable capture.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Save a valid body edit then submit an empty replacement.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A valid body edit changes the working body while retaining the original. An empty replacement returns 400 bad_request and leaves the edited record intact.

Harness: [`qa/exploratory/intake-body-boundaries/journey.mjs`](../../../qa/exploratory/intake-body-boundaries/journey.mjs)
