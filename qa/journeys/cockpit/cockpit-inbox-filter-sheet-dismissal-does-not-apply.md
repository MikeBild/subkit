# cockpit-inbox-filter-sheet-dismissal-does-not-apply

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Dismiss an unapplied inbox filter and retain the visible list  
**Who:** Inbox curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Dismiss an unapplied inbox filter and retain the visible list  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-inbox-controls-b`

**Then (acceptance criteria):**

1. Closing the filter sheet without applying keeps the current Inbox rows

Harness: [`qa/exploratory/cockpit-inbox-controls-b/journey.mjs`](../../../qa/exploratory/cockpit-inbox-controls-b/journey.mjs)
