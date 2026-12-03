# clipper-http-evidence-returns-newest-capture-not-last-received

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen a clip whose follow-up captures arrived out of order and distinguish source time from request arrival order.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reopen a clip whose follow-up captures arrived out of order and distinguish source time from request arrival order.  
**Read back through:** Clipper HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-inbox-b`

**Then (acceptance criteria):**

1. The clip detail reports newer capture timestamps first even if the earlier capture was received last.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-b/journey.mjs)
