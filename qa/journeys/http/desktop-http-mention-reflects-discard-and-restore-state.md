# desktop-http-mention-reflects-discard-and-restore-state

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** New mention reads expose the current state and version as a quick note is discarded and restored.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. New mention reads expose the current state and version as a quick note is discarded and restored.

Harness: [`qa/exploratory/clipper-atomic-edit-and-desktop-note-state/journey.mjs`](../../../qa/exploratory/clipper-atomic-edit-and-desktop-note-state/journey.mjs)
