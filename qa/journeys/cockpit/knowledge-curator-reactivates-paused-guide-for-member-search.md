# knowledge-curator-reactivates-paused-guide-for-member-search

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reactivate the same paused source in Cockpit and make its latest approved guidance searchable to a fresh member without changing its history or sibling.  
**Who:** Knowledge reviewer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reactivate the same paused source in Cockpit and make its latest approved guidance searchable to a fresh member without changing its history or sibling.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated · suite `knowledge-reactivation`

**Then (acceptance criteria):**

1. Reactivate the same paused source in Cockpit and make its latest approved guidance searchable to a fresh member without changing its history or sibling.

Harness: [`qa/exploratory/knowledge-reactivation/journey.mjs`](../../../qa/exploratory/knowledge-reactivation/journey.mjs)
