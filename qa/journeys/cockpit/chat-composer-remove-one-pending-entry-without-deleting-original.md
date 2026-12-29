# chat-composer-remove-one-pending-entry-without-deleting-original

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Remove only the selected staged file  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Remove one of two pending entries in the Cockpit.  
**Read back through:** Cockpit and the public HTTP read  
**Status:** automated · suite `launcher-qa14511-cockpit`

**Then (acceptance criteria):**

1. The other entry stays pending and both original files remain readable.

Harness: [`qa/cockpit/qa14511/journey.mjs`](../../../qa/cockpit/qa14511/journey.mjs)
