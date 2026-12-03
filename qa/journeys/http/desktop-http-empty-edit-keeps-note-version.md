# desktop-http-empty-edit-keeps-note-version

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Submitting an edit with no editable field is rejected and leaves the note unchanged before a corrected retry.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Submitting an edit with no editable field is rejected and leaves the note unchanged before a corrected retry.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-readback/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-readback/journey.mjs)
