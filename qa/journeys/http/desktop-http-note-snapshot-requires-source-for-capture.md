# desktop-http-note-snapshot-requires-source-for-capture

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A quick note with an original title and no source is accepted. Source URL metadata without a capture address is rejected without adding a note.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Submit a valid baseline and an invalid update, then independently read the saved intake record.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-intake-validation`

**Then (acceptance criteria):**

1. A quick note with an original title and no source is accepted. Source URL metadata without a capture address is rejected without adding a note.

Harness: [`qa/exploratory/http-intake-validation/journey.mjs`](../../../qa/exploratory/http-intake-validation/journey.mjs)
