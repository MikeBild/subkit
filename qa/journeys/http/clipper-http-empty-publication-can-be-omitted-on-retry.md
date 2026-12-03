# clipper-http-empty-publication-can-be-omitted-on-retry

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An empty publication label is rejected. Omitting the optional field allows capture with the source preserved.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty publication label is rejected. Omitting the optional field allows capture with the source preserved.

Harness: [`qa/exploratory/clipper-publication-and-desktop-request-id/journey.mjs`](../../../qa/exploratory/clipper-publication-and-desktop-request-id/journey.mjs)
