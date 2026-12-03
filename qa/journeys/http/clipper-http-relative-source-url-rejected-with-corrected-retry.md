# clipper-http-relative-source-url-rejected-with-corrected-retry

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A relative source URL is rejected without creating an item. The corrected absolute URL is recorded as original provenance.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A relative source URL is rejected without creating an item. The corrected absolute URL is recorded as original provenance.

Harness: [`qa/exploratory/clipper-source-url-and-desktop-version-floor/journey.mjs`](../../../qa/exploratory/clipper-source-url-and-desktop-version-floor/journey.mjs)
