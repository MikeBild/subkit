# clipper-http-edited-inbox-item-moves-to-top-without-changing-capture-date

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After editing an older clip, find it first in the inbox while retaining its original timestamp.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** After editing an older clip, find it first in the inbox while retaining its original timestamp.  
**Read back through:** Clipper HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-inbox-b`

**Then (acceptance criteria):**

1. The reopened inbox orders the last-edited clip first but preserves its immutable capture timestamp.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-b/journey.mjs)
