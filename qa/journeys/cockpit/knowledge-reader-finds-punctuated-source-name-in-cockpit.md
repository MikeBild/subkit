# knowledge-reader-finds-punctuated-source-name-in-cockpit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find a punctuated source name in Cockpit  
**Who:** Knowledge reader  
**Given:** Isolated signed Engine with synthetic data and independent user readback.  
**When:** Use a localized source name containing ampersand and plus in Cockpit source-name discovery. Open the exact matching source and verify its identity and content independently of a near-match control.  
**Read back through:** Cockpit and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Use a localized source name containing ampersand and plus in Cockpit source-name discovery. Open the exact matching source and verify its identity and content independently of a near-match control.

Harness: [`qa/knowledge-search/surfaces-and-recovery.mjs`](../../../qa/knowledge-search/surfaces-and-recovery.mjs)
