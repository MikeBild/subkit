# cockpit-upload-queue-same-batch-dedup-control

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Store one copy of two selections with identical content and keep a different third file  
**Who:** File uploader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Store one copy of two selections with identical content and keep a different third file  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-file-upload-queue-b`

**Then (acceptance criteria):**

1. A duplicate in the same upload selection does not add a second stored record, and a different file still uploads

Harness: [`qa/exploratory/cockpit-file-upload-queue-b/journey.mjs`](../../../qa/exploratory/cockpit-file-upload-queue-b/journey.mjs)
