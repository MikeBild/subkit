# desktop-http-editor-does-not-replace-quick-note-collector

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Editing a quick note changes its working title while attribution still names the original collector.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Capture or edit an item over HTTP and reopen it with another workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Editing a quick note changes its working title while attribution still names the original collector.

Harness: [`qa/exploratory/clipper-desktop-http-provenance/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-provenance/journey.mjs)
