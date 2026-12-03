# intake-editor-note-limit-preserves-last-valid-version

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save a note at the 20000-character boundary and reject a longer note without changing the item.  
**Who:** Intake editor  
**Given:** Managed Cloud isolated Engine and PostgreSQL, synthetic editors and independent reader.  
**When:** Save a 20,000-character note, then try to replace it with a 20,001-character note.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The full 20,000-character note is saved. A 20,001-character replacement returns 400 bad_request and leaves the saved item intact.

Harness: [`qa/exploratory/intake-version-limits/journey.mjs`](../../../qa/exploratory/intake-version-limits/journey.mjs)
