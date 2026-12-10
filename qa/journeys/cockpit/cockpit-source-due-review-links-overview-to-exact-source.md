# cockpit-source-due-review-links-overview-to-exact-source

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Plan a review and follow the due reminder from the Inbox to that source.  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Plan a review and follow the due reminder from the Inbox to that source.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-source-controls-b`

**Then (acceptance criteria):**

1. A saved overdue review appears in the Inbox and the Review action opens the corresponding source.

Harness: [`qa/exploratory/cockpit-source-controls-b/journey.mjs`](../../../qa/exploratory/cockpit-source-controls-b/journey.mjs)
