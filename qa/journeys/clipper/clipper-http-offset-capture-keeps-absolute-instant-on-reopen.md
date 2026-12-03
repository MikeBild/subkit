# clipper-http-offset-capture-keeps-absolute-instant-on-reopen

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collect a page with a non-whole-hour time offset and reopen it at the same absolute instant.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Collect a page with a non-whole-hour time offset and reopen it at the same absolute instant.  
**Read back through:** Clipper HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-collection-b`

**Then (acceptance criteria):**

1. A capture with an explicit +05:45 offset reopens at the same absolute instant, distinct from the same wall time in UTC.

Harness: [`qa/exploratory/clipper-desktop-http-collection-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-collection-b/journey.mjs)
