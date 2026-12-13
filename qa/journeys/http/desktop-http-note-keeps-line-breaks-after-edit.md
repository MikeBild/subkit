# desktop-http-note-keeps-line-breaks-after-edit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A multiline body edit round-trips exactly and leaves the original quick-note snapshot intact.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Run positive and negative HTTP requests and independently read the intake records.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-clips-and-notes`

**Then (acceptance criteria):**

1. A multiline body edit round-trips exactly and leaves the original quick-note snapshot intact.

Harness: [`qa/exploratory/http-clips-and-notes/journey.mjs`](../../../qa/exploratory/http-clips-and-notes/journey.mjs)
