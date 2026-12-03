# desktop-http-same-filename-distinct-bytes-reopen-separately

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collect two different files with the same filename and independently download the exact bytes of each item.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Collect two different files with the same filename and independently download the exact bytes of each item.  
**Read back through:** Desktop HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-source-b`

**Then (acceptance criteria):**

1. Two uploads with the same local filename but different bytes remain distinguishable by their inbox and attachment IDs.

Harness: [`qa/exploratory/clipper-desktop-http-source-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-source-b/journey.mjs)
