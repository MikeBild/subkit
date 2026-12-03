# clipper-http-new-personal-default-does-not-reclassify-existing-capture

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Change personal default category and verify only a later capture follows it, leaving the earlier clip in its shared category.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Change personal default category and verify only a later capture follows it, leaving the earlier clip in its shared category.  
**Read back through:** Clipper HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-collection-b`

**Then (acceptance criteria):**

1. Changing the personal default applies to a subsequent capture without reclassifying an existing clip.

Harness: [`qa/exploratory/clipper-desktop-http-collection-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-collection-b/journey.mjs)
