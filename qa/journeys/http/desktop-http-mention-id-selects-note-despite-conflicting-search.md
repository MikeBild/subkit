# desktop-http-mention-id-selects-note-despite-conflicting-search

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Exact note ID lookup returns the selected note even when the accompanying title query would find a different note.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Exact note ID lookup returns the selected note even when the accompanying title query would find a different note.

Harness: [`qa/exploratory/clipper-personal-defaults-and-desktop-mention-id/journey.mjs`](../../../qa/exploratory/clipper-personal-defaults-and-desktop-mention-id/journey.mjs)
