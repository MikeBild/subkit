# engine-http-knowledge-undo-restore-reopens-newer-documents

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A restore can be undone by restoring the superseded revision, with both actions preserved in history.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A restore can be undone by restoring the superseded revision, with both actions preserved in history.

Harness: [`qa/exploratory/engine-http-knowledge-version-restore/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-version-restore/journey.mjs)
