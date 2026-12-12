# desktop-http-stale-restore-keeps-note-discarded

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A stale restore returns 409 and leaves a note discarded. A fresh version restores the note to collected.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Run positive and negative HTTP requests and independently read the intake records.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-source-and-restore`

**Then (acceptance criteria):**

1. A stale restore returns 409 and leaves a note discarded. A fresh version restores the note to collected.

Harness: [`qa/exploratory/http-source-and-restore/journey.mjs`](../../../qa/exploratory/http-source-and-restore/journey.mjs)
