# engine-http-knowledge-history-note-identifies-editor

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A change note and its actual editor are visible on the new history row after a second person edits the source.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A change note and its actual editor are visible on the new history row after a second person edits the source.

Harness: [`qa/exploratory/engine-http-knowledge-version-restore/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-version-restore/journey.mjs)
