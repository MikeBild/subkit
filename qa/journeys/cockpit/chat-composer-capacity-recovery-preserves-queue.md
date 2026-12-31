# chat-composer-capacity-recovery-preserves-queue

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use a full file queue again after removing an entry  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Try to add an eleventh file, remove one of the ten existing entries, then try again.  
**Read back through:** Cockpit and public HTTP readback  
**Status:** automated · suite `launcher-qa14505-cockpit`

**Then (acceptance criteria):**

1. While the list is full, nothing changes partially; after the removal, the list accepts the new file.

Harness: [`qa/cockpit/qa14505/journey.mjs`](../../../qa/cockpit/qa14505/journey.mjs)
