# desktop-http-stale-delete-after-note-edit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A signed-in stale delete conflicts and preserves a discarded note. The current revision can then be removed.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Run positive and negative HTTP requests and independently read the intake records.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-clip-note-controls`

**Then (acceptance criteria):**

1. A signed-in stale delete conflicts and preserves a discarded note. The current revision can then be removed.

Harness: [`qa/exploratory/http-clip-note-controls/journey.mjs`](../../../qa/exploratory/http-clip-note-controls/journey.mjs)
