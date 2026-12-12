# desktop-http-note-request-conflict-preserves-first-capture

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the first quick note when a request ID is reused with changed content  
**Who:** Desktop quick-note author  
**Given:** Synthetic clips and notes, two independent identities and isolated signed Engine.  
**When:** Submit a new note, replay exactly, then reuse the request ID with different text.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-clipper-desktop-capture-consistency`

**Then (acceptance criteria):**

1. Retrying an identical quick-note request returns the same item. Changed content with that request ID gets 409 and must not replace or duplicate the original.

Harness: [`qa/exploratory/clipper-desktop-capture-consistency/journey.mjs`](../../../qa/exploratory/clipper-desktop-capture-consistency/journey.mjs)
