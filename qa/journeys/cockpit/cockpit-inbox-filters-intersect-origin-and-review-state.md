# cockpit-inbox-filters-intersect-origin-and-review-state

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Filter the Inbox by both capture origin and collected state  
**Who:** Inbox curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Filter the Inbox by both capture origin and collected state  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-inbox-controls-b`

**Then (acceptance criteria):**

1. The collected browser filter excludes the collected note and the browser item under review

Harness: [`qa/exploratory/cockpit-inbox-controls-b/journey.mjs`](../../../qa/exploratory/cockpit-inbox-controls-b/journey.mjs)
