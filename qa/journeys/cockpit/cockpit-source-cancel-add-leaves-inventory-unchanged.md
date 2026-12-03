# cockpit-source-cancel-add-leaves-inventory-unchanged

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Cancel a filled add-source dialog and verify no source was saved.  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Cancel a filled add-source dialog and verify no source was saved.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-source-controls-b`

**Then (acceptance criteria):**

1. Cancelling the filled source form does not add a record and the source list is available again.

Harness: [`qa/exploratory/cockpit-source-controls-b/journey.mjs`](../../../qa/exploratory/cockpit-source-controls-b/journey.mjs)
