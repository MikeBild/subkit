# knowledge-review-oldest-retained-source-version

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After 51 saved editions, a fresh curator can identify and read the oldest retained edition, compare with the current edition, and confirm the sibling was unaffected.  
**Who:** Knowledge reviewer  
**Given:** Signed v12.1.6 Engine and CLI, disposable managed Linux, synthetic curator and distinct member sessions.  
**When:** After 51 saved editions, a fresh curator can identify and read the oldest retained edition, compare with the current edition, and confirm the sibling was unaffected.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. After 51 saved editions, a fresh curator can identify and read the oldest retained edition, compare with the current edition, and confirm the sibling was unaffected.

Harness: [`qa/exploratory/knowledge-version-review/journey.mjs`](../../../qa/exploratory/knowledge-version-review/journey.mjs)
