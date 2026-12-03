# desktop-http-edit-file-note-preserves-original-download

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Edit the working copy of a file inbox item without changing the independently downloaded original bytes.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Edit the working copy of a file inbox item without changing the independently downloaded original bytes.  
**Read back through:** Desktop HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-collection-b`

**Then (acceptance criteria):**

1. Editing a file item’s working title and text preserves the original snapshot and the original downloadable file.

Harness: [`qa/exploratory/clipper-desktop-http-collection-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-collection-b/journey.mjs)
