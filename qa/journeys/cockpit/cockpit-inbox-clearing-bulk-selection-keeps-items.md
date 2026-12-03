# cockpit-inbox-clearing-bulk-selection-keeps-items

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clear multiple selected items without changing their persisted state  
**Who:** Inbox curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Clear multiple selected items without changing their persisted state  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-inbox-controls-b`

**Then (acceptance criteria):**

1. Clear two bulk selections without changing either persisted entry

Harness: [`qa/exploratory/cockpit-inbox-controls-b/journey.mjs`](../../../qa/exploratory/cockpit-inbox-controls-b/journey.mjs)
