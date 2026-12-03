# desktop-http-quick-note-move-updates-mention-category

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A moved quick note leaves its old category, appears in the new category, and reports the new category in mention metadata.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Move or restore a synthetic item and verify the state through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A moved quick note leaves its old category, appears in the new category, and reports the new category in mention metadata.

Harness: [`qa/exploratory/clipper-desktop-http-relocation/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-relocation/journey.mjs)
