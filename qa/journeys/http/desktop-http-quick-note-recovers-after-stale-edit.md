# desktop-http-quick-note-recovers-after-stale-edit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover a quick note edit after a version conflict.  
**Who:** Quick note editor  
**Given:** Two independent identities in one isolated local workspace.  
**When:** Edit the same note from two identities, then retry the stale edit using the refreshed version.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-clipper-http-edit-boundaries`

**Then (acceptance criteria):**

1. The stale edit returns 409 and preserves the winning title. The retry saves the second title and preserves the original snapshot.

Harness: [`qa/exploratory/clipper-http-edit-boundaries/journey.mjs`](../../../qa/exploratory/clipper-http-edit-boundaries/journey.mjs)
