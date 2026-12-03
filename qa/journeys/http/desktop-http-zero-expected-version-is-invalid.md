# desktop-http-zero-expected-version-is-invalid

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Version zero is rejected by input validation. A corrected request with the initial positive version updates the note once.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Version zero is rejected by input validation. A corrected request with the initial positive version updates the note once.

Harness: [`qa/exploratory/clipper-source-url-and-desktop-version-floor/journey.mjs`](../../../qa/exploratory/clipper-source-url-and-desktop-version-floor/journey.mjs)
