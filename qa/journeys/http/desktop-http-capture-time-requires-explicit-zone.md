# desktop-http-capture-time-requires-explicit-zone

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A local timestamp without a timezone is rejected without collecting a note. Retrying with UTC records the supplied instant.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A local timestamp without a timezone is rejected without collecting a note. Retrying with UTC records the supplied instant.

Harness: [`qa/exploratory/clipper-provenance-and-desktop-timestamp/journey.mjs`](../../../qa/exploratory/clipper-provenance-and-desktop-timestamp/journey.mjs)
