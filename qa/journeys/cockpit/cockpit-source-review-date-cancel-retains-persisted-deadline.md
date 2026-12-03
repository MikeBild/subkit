# cockpit-source-review-date-cancel-retains-persisted-deadline

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Cancel an edit to the existing review deadline without writing a new one.  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Cancel an edit to the existing review deadline without writing a new one.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-source-controls-b`

**Then (acceptance criteria):**

1. Cancelling a changed review date preserves the previously stored date and reopens that earlier value.

Harness: [`qa/exploratory/cockpit-source-controls-b/journey.mjs`](../../../qa/exploratory/cockpit-source-controls-b/journey.mjs)
