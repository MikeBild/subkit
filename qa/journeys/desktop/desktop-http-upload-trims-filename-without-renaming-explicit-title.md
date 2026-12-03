# desktop-http-upload-trims-filename-without-renaming-explicit-title

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Normalize an attachment filename padded with spaces while preserving the separately provided inbox title.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Normalize an attachment filename padded with spaces while preserving the separately provided inbox title.  
**Read back through:** Desktop HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-source-b`

**Then (acceptance criteria):**

1. Whitespace padding is removed from a file name without replacing the separately supplied title shown in the inbox.

Harness: [`qa/exploratory/clipper-desktop-http-source-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-source-b/journey.mjs)
