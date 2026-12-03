# desktop-http-quick-note-reset-default-applies-inbox

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Returning a personal default to Inbox makes the next uncategorized quick note land there and leaves the earlier note in its category.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Returning a personal default to Inbox makes the next uncategorized quick note land there and leaves the earlier note in its category.

Harness: [`qa/exploratory/clipper-desktop-http-provenance-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-provenance-b/journey.mjs)
