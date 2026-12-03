# clipper-http-missing-item-edit-does-not-change-neighbor

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An edit for an unknown capture returns not_found and leaves a real neighboring capture editable.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An edit for an unknown capture returns not_found and leaves a real neighboring capture editable.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-lifecycle/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-lifecycle/journey.mjs)
