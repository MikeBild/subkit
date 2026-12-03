# desktop-http-attachment-inbox-move-keeps-file-reference

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Move an attachment item between named inbox categories without replacing its file.  
**Who:** Inbox operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Move an attachment item between named inbox categories without replacing its file.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-attachment-filters-b`

**Then (acceptance criteria):**

1. Moving an existing attachment item changes its category membership but preserves the attached file reference.

Harness: [`qa/exploratory/clipper-desktop-http-attachment-filters-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-attachment-filters-b/journey.mjs)
