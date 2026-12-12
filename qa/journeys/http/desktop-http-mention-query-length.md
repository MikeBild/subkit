# desktop-http-mention-query-length

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A 200-character title query finds exactly the matching note. A 201-character query is refused with the note unchanged.  
**Who:** Intake user  
**Given:** Synthetic intake records and independent HTTP reader in an isolated signed Engine.  
**When:** Test the maximum and one character over it, then independently read the saved intake record.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-capture-text-limits`

**Then (acceptance criteria):**

1. A 200-character title query finds exactly the matching note. A 201-character query is refused with the note unchanged.

Harness: [`qa/exploratory/http-capture-text-limits/journey.mjs`](../../../qa/exploratory/http-capture-text-limits/journey.mjs)
