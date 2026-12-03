# desktop-http-same-text-note-and-page-retain-different-origins

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collecting text as a source page after discarding a quick note with the same text creates a capture without relabeling the historical note.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Collecting text as a source page after discarding a quick note with the same text creates a capture without relabeling the historical note.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-lifecycle/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-lifecycle/journey.mjs)
