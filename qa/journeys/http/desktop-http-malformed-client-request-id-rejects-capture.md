# desktop-http-malformed-client-request-id-rejects-capture

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A request without a valid UUID produces no quick note. A corrected request stores exactly one note and its request ID.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A request without a valid UUID produces no quick note. A corrected request stores exactly one note and its request ID.

Harness: [`qa/exploratory/clipper-publication-and-desktop-request-id/journey.mjs`](../../../qa/exploratory/clipper-publication-and-desktop-request-id/journey.mjs)
