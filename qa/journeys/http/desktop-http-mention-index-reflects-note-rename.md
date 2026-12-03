# desktop-http-mention-index-reflects-note-rename

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After a quick note is renamed, mention search finds its current title and version and the old title no longer matches.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. After a quick note is renamed, mention search finds its current title and version and the old title no longer matches.

Harness: [`qa/exploratory/clipper-state-and-desktop-mention/journey.mjs`](../../../qa/exploratory/clipper-state-and-desktop-mention/journey.mjs)
