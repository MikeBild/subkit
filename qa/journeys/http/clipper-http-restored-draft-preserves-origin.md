# clipper-http-restored-draft-preserves-origin

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopening a recovered browser draft preserves its restored_draft origin and original source URL.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Capture or edit an item over HTTP and reopen it with another workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Reopening a recovered browser draft preserves its restored_draft origin and original source URL.

Harness: [`qa/exploratory/clipper-desktop-http-provenance/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-provenance/journey.mjs)
