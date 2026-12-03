# desktop-http-file-with-utf8-bom-keeps-original-bytes

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collect a Unicode text file with a UTF-8 byte-order mark and preserve the exact attachment while showing readable text.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Collect a Unicode text file with a UTF-8 byte-order mark and preserve the exact attachment while showing readable text.  
**Read back through:** Desktop HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-inbox-b`

**Then (acceptance criteria):**

1. The inbox renders UTF-8 text without a byte-order marker while the original downloadable attachment remains byte-identical.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-b/journey.mjs)
